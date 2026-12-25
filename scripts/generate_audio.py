
import requests
import csv
import time
from pathlib import Path
from io import StringIO


# ==========================================
# 1. 기본 경로 설정
# ==========================================

BASE_DIR = Path(__file__).resolve().parent.parent
ENV_PATH = BASE_DIR / ".env"
AUDIO_DIR = BASE_DIR / "audio"

AUDIO_DIR.mkdir(exist_ok=True)

CSV_URL = (
    "https://docs.google.com/spreadsheets/d/e/"
    "2PACX-1vTCWS6rf28jY9UF9769EHf-FSghrW_Fgre5SG0aOHNuKQ9ic7EFJsdei_lgI19ZtRAp9BCUvXVrlUuG/pub"
    "?gid=0&single=true&output=csv"
)


# ==========================================
# 2. API Key 불러오기
# ==========================================

def load_api_key():

    if not ENV_PATH.exists():
        raise FileNotFoundError(".env 파일을 찾을 수 없습니다.")

    with open(ENV_PATH, "r", encoding="utf-8") as file:

        for line in file:

            if line.strip().startswith("ELEVENLABS_API_KEY="):

                return line.strip().split("=", 1)[1].strip()

    raise ValueError(".env 파일에서 API Key를 찾을 수 없습니다.")


API_KEY = load_api_key()


# ==========================================
# 3. 언어별 Voice ID
# ==========================================

VOICES = {
    "English": "uIZsnBL0YK1S5j69bAih",
    "Spanish": "1977zvkkuQjcJMN1nknJ",
    "Korean": "PHSYRzIKkurgyxiZSqKM"
}


# ==========================================
# 4. Google Sheets 데이터 불러오기
# ==========================================

def load_sheet_data():

    print("\nGoogle Sheets 데이터 불러오는 중...")

    response = requests.get(
        CSV_URL,
        timeout=30
    )

    response.raise_for_status()
    response.encoding = "utf-8-sig"

    reader = csv.DictReader(StringIO(response.text))

    required_columns = [
        "ID",
        "Language",
        "Word",
        "Meaning",
        "Example",
        "Example Meaning"
    ]

    if not reader.fieldnames:
        raise ValueError("Google Sheets 데이터를 읽을 수 없습니다.")

    missing_columns = [
        column for column in required_columns
        if column not in reader.fieldnames
    ]

    if missing_columns:
        raise ValueError(
            f"필수 열이 없습니다: {missing_columns}"
        )

    rows = [
        row for row in reader
        if row.get("Word", "").strip()
    ]

    if not rows:
        raise ValueError("단어 데이터가 없습니다.")

    # 데이터 검증
    seen_ids = set()

    for row in rows:

        word_id = row["ID"].strip()

        if not word_id:
            raise ValueError("ID가 비어 있는 단어가 있습니다.")

        if word_id in seen_ids:
            raise ValueError(f"중복된 ID가 있습니다: {word_id}")

        seen_ids.add(word_id)

        for column in required_columns:

            if not row.get(column, "").strip():
                raise ValueError(
                    f"ID {word_id}: {column} 데이터가 비어 있습니다."
                )

        language = row["Language"].strip()

        if language not in VOICES:
            raise ValueError(
                f"ID {word_id}: 지원하지 않는 언어입니다: {language}"
            )

    print(f"전체 단어: {len(rows)}개")

    return rows


# ==========================================
# 5. 파일명 만들기
# ==========================================

def make_filename(prefix, word_id):

    return f"{prefix}_{word_id.zfill(3)}.mp3"


# ==========================================
# 6. 음성 생성 함수
# ==========================================

def generate_audio(text, voice_id, filename):

    save_path = AUDIO_DIR / filename

    # 이미 정상적으로 존재하는 파일은 건너뛰기
    if save_path.exists() and save_path.stat().st_size > 0:

        print(f"[건너뜀] {filename}")

        return "skipped"

    url = (
        f"https://api.elevenlabs.io/v1/text-to-speech/"
        f"{voice_id}"
    )

    headers = {
        "xi-api-key": API_KEY,
        "Content-Type": "application/json"
    }

    data = {
        "text": text,
        "model_id": "eleven_multilingual_v2",
        "voice_settings": {
            "stability": 0.5,
            "similarity_boost": 0.75,
            "style": 0,
            "use_speaker_boost": True
        }
    }

    for attempt in range(1, 4):

        try:

            response = requests.post(
                url,
                headers=headers,
                json=data,
                timeout=120
            )

            if response.status_code == 200:

                # 임시 파일로 저장한 후 완성 파일로 변경
                temp_path = save_path.with_suffix(".tmp")

                with open(temp_path, "wb") as audio_file:
                    audio_file.write(response.content)

                temp_path.replace(save_path)

                print(f"[완료] {filename}")

                return "success"

            print(
                f"[오류] {filename} "
                f"상태 코드: {response.status_code}"
            )

            print(response.text[:300])

            # 사용량 제한 또는 서버 오류는 재시도
            if response.status_code == 429 or response.status_code >= 500:

                retry_after = response.headers.get("Retry-After")

                try:
                    wait_time = float(retry_after)
                except (TypeError, ValueError):
                    wait_time = 10 * attempt

                print(f"{wait_time}초 후 재시도합니다.")

                time.sleep(wait_time)

                continue

            return "failed"

        except requests.RequestException as error:

            print(f"[연결 오류] {filename}: {error}")

            time.sleep(5 * attempt)

    print(f"[실패] {filename}")

    return "failed"


# ==========================================
# 7. 전체 음성 생성
# ==========================================

def main():

    rows = load_sheet_data()

    total_files = len(rows) * 4

    success = 0
    skipped = 0
    failed = 0

    failed_files = []

    print("\n" + "=" * 45)
    print("ElevenLabs 음성 생성 시작")
    print("=" * 45)

    print(f"전체 단어: {len(rows)}개")
    print(f"예상 음성 파일: {total_files}개")
    print(f"저장 위치: {AUDIO_DIR}")

    print("=" * 45)

    input("\n생성을 시작하려면 Enter를 누르세요. ")

    for index, row in enumerate(rows, start=1):

        word_id = row["ID"].strip()
        language = row["Language"].strip()

        foreign_voice = VOICES[language]
        korean_voice = VOICES["Korean"]

        audio_items = [

            (
                make_filename("word", word_id),
                row["Word"].strip(),
                foreign_voice
            ),

            (
                make_filename("meaning", word_id),
                row["Meaning"].strip(),
                korean_voice
            ),

            (
                make_filename("sentence", word_id),
                row["Example"].strip(),
                foreign_voice
            ),

            (
                make_filename("sentence_meaning", word_id),
                row["Example Meaning"].strip(),
                korean_voice
            )

        ]

        print("\n" + "-" * 45)

        print(
            f"[{index}/{len(rows)}] "
            f"{row['Word']} ({language})"
        )

        print("-" * 45)

        for filename, text, voice_id in audio_items:

            result = generate_audio(
                text=text,
                voice_id=voice_id,
                filename=filename
            )

            if result == "success":

                success += 1

            elif result == "skipped":

                skipped += 1

            else:

                failed += 1
                failed_files.append(filename)

            time.sleep(0.5)

    # ======================================
    # 8. 최종 결과
    # ======================================

    print("\n" + "=" * 45)
    print("음성 생성 작업 완료")
    print("=" * 45)

    print(f"생성 성공: {success}개")
    print(f"기존 파일 건너뜀: {skipped}개")
    print(f"실패: {failed}개")
    print(f"전체 대상: {total_files}개")

    print(f"\n저장 위치: {AUDIO_DIR}")

    if failed_files:

        print("\n[실패한 파일 목록]")

        for filename in failed_files:
            print(filename)

    else:

        print("\n모든 음성이 정상적으로 생성되었습니다!")

    print("=" * 45)


# ==========================================
# 9. 실행
# ==========================================

if __name__ == "__main__":
    main()