import requests
import csv
from io import StringIO
from collections import Counter

# Google Sheets CSV 주소
CSV_URL = "https://docs.google.com/spreadsheets/d/e/2PACX-1vTCWS6rf28jY9UF9769EHf-FSghrW_Fgre5SG0aOHNuKQ9ic7EFJsdei_lgI19ZtRAp9BCUvXVrlUuG/pub?gid=0&single=true&output=csv"


def main():

    print("=" * 45)
    print("Google Sheets 데이터 확인")
    print("=" * 45)

    response = requests.get(CSV_URL, timeout=30)
    response.raise_for_status()

    response.encoding = "utf-8-sig"

    reader = csv.DictReader(StringIO(response.text))

    rows = [
        row for row in reader
        if row.get("Word", "").strip()
    ]

    print(f"\n전체 단어 수: {len(rows)}개")

    # 언어별 단어 수
    languages = Counter(
        row.get("Language", "").strip()
        for row in rows
    )

    print("\n[언어별 단어 수]")

    for language, count in languages.items():
        print(f"{language}: {count}개")

    # 필수 데이터 확인
    required_columns = [
        "ID",
        "Language",
        "Word",
        "Meaning",
        "Example",
        "Example Meaning"
    ]

    missing_rows = []

    for row in rows:
        missing = [
            column
            for column in required_columns
            if not row.get(column, "").strip()
        ]

        if missing:
            missing_rows.append(
                (row.get("ID", "ID 없음"), missing)
            )

    print("\n[데이터 누락 확인]")

    if missing_rows:
        for word_id, missing in missing_rows:
            print(f"ID {word_id}: {', '.join(missing)} 누락")
    else:
        print("누락된 데이터가 없습니다.")

    # 예상 음성 파일 수
    complete_count = len(rows) - len(missing_rows)

    print("\n[음성 생성 예상]")

    print(f"전체 단어 기준: {len(rows) * 4}개")
    print(f"데이터 완전한 단어 기준: {complete_count * 4}개")

    print("\n현재 단계에서는 음성을 생성하지 않습니다.")

    print("=" * 45)
    print("데이터 확인 완료")
    print("=" * 45)


if __name__ == "__main__":
    main()
    