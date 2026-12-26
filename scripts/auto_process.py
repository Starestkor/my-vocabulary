import csv
import os
import time
import requests
import firebase_admin

from pathlib import Path
from io import StringIO
from firebase_admin import credentials, storage


BASE_DIR = Path(__file__).resolve().parent.parent
AUDIO_DIR = BASE_DIR / "audio"
SERVICE_ACCOUNT = BASE_DIR / "firebase-service-account.json"

CSV_URL = (
    "https://docs.google.com/spreadsheets/d/e/"
    "2PACX-1vTCWS6rf28jY9UF9769EHf-FSghrW_Fgre5SG0aOHNuKQ9ic7EFJsdei_lgI19ZtRAp9BCUvXVrlUuG/pub"
    "?gid=0&single=true&output=csv"
)

BUCKET_NAME = "my-vocabulary-bb9db.firebasestorage.app"

VOICES = {
    "English": "uIZsnBL0YK1S5j69bAih",
    "Spanish": "1977zvkkuQjcJMN1nknJ",
    "Korean": "PHSYRzIKkurgyxiZSqKM"
}

AUDIO_DIR.mkdir(exist_ok=True)


def load_api_key():
    if os.environ.get('ELEVENLABS_API_KEY'):
        return os.environ['ELEVENLABS_API_KEY'].strip()

    env_path = BASE_DIR / ".env"

    if not env_path.exists():
        raise FileNotFoundError(".env 파일이 없습니다.")

    for line in env_path.read_text(encoding="utf-8").splitlines():
        if line.strip().startswith("ELEVENLABS_API_KEY="):
            return line.split("=", 1)[1].strip().strip('"').strip("'")

    raise ValueError("ElevenLabs API Key를 찾을 수 없습니다.")


def load_rows():
    response = requests.get(CSV_URL, timeout=30)
    response.raise_for_status()
    response.encoding = "utf-8-sig"

    reader = csv.DictReader(StringIO(response.text))

    required = [
        "ID", "Language", "Word", "Meaning",
        "Example", "Example Meaning"
    ]

    if not reader.fieldnames or any(c not in reader.fieldnames for c in required):
        raise ValueError("Google Sheets 열 구성을 확인해 주세요.")

    rows = [r for r in reader if r.get("Word", "").strip()]
    seen = set()

    for row in rows:
        word_id = row["ID"].strip()

        if not word_id or word_id in seen:
            raise ValueError(f"ID가 비어 있거나 중복되었습니다: {word_id}")

        seen.add(word_id)

        for column in required:
            if not row.get(column, "").strip():
                raise ValueError(f"ID {word_id}: {column} 누락")

        if row["Language"].strip() not in VOICES:
            raise ValueError(
                f"ID {word_id}: 지원하지 않는 언어 {row['Language']}"
            )

    return rows


def generate_audio(text, voice_id, filename, api_key):
    save_path = AUDIO_DIR / filename

    if save_path.exists() and save_path.stat().st_size > 0:
        return True

    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"

    headers = {
        "xi-api-key": api_key,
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
                temp_path = save_path.with_suffix(".tmp")
                temp_path.write_bytes(response.content)
                temp_path.replace(save_path)
                print(f"[생성 완료] {filename}")
                return True

            print(f"[생성 오류] {filename}: {response.status_code}")

            if response.status_code == 429 or response.status_code >= 500:
                wait = response.headers.get("Retry-After")
                try:
                    wait = float(wait)
                except (TypeError, ValueError):
                    wait = 10 * attempt

                time.sleep(wait)
                continue

            return False

        except requests.RequestException as error:
            print(f"[연결 오류] {filename}: {error}")
            time.sleep(5 * attempt)

    return False


def main():
    api_key = load_api_key()

    if not SERVICE_ACCOUNT.exists():
        raise FileNotFoundError("Firebase 인증 파일이 없습니다.")

    cred = credentials.Certificate(str(SERVICE_ACCOUNT))

    if not firebase_admin._apps:
        firebase_admin.initialize_app(
            cred,
            {"storageBucket": BUCKET_NAME}
        )

    bucket = storage.bucket()

    rows = load_rows()

    print(f"Google Sheets 단어 수: {len(rows)}")
    print("자동 음성 처리 시작")

    success = 0
    failed = 0

    for row in rows:
        word_id = row["ID"].strip()
        language = row["Language"].strip()

        foreign_voice = VOICES[language]
        korean_voice = VOICES["Korean"]

        items = [
            (f"word_{word_id.zfill(3)}.mp3", row["Word"], foreign_voice),
            (f"meaning_{word_id.zfill(3)}.mp3", row["Meaning"], korean_voice),
            (f"sentence_{word_id.zfill(3)}.mp3", row["Example"], foreign_voice),
            (
                f"sentence_meaning_{word_id.zfill(3)}.mp3",
                row["Example Meaning"],
                korean_voice
            )
        ]

        for filename, text, voice_id in items:
            destination = f"audio/{filename}"
            blob = bucket.blob(destination)

            if blob.exists():
                print(f"[Firebase 기존 파일] {filename}")
                continue

            if not generate_audio(text, voice_id, filename, api_key):
                failed += 1
                continue

            local_file = AUDIO_DIR / filename

            try:
                blob.upload_from_filename(
                    str(local_file),
                    content_type="audio/mpeg"
                )
                print(f"[업로드 완료] {filename}")
                success += 1

            except Exception as error:
                print(f"[업로드 실패] {filename}: {error}")
                failed += 1

            time.sleep(0.5)

    print("=" * 40)
    print(f"신규 업로드: {success}개")
    print(f"실패: {failed}개")
    print("작업 종료")
    print("=" * 40)


if __name__ == "__main__":
    main()
