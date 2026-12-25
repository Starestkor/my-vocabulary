
import firebase_admin
from firebase_admin import credentials, storage
from pathlib import Path

# 프로젝트 경로
BASE_DIR = Path(__file__).resolve().parent.parent

# 인증 파일
SERVICE_ACCOUNT = BASE_DIR / "firebase-service-account.json"

# MP3 폴더
AUDIO_DIR = BASE_DIR / "audio"

# Firebase Storage 버킷
BUCKET_NAME = "my-vocabulary-bb9db.firebasestorage.app"


def main():
    print("Firebase 연결을 시작합니다.")

    # 인증 파일 확인
    if not SERVICE_ACCOUNT.exists():
        print("오류: firebase-service-account.json 파일을 찾을 수 없습니다.")
        return

    # MP3 폴더 확인
    if not AUDIO_DIR.exists():
        print("오류: audio 폴더를 찾을 수 없습니다.")
        return

    # Firebase 초기화
    cred = credentials.Certificate(str(SERVICE_ACCOUNT))

    firebase_admin.initialize_app(
        cred,
        {"storageBucket": BUCKET_NAME}
    )

    bucket = storage.bucket()

    files = sorted(AUDIO_DIR.glob("*.mp3"))

    print(f"\n업로드 대상: {len(files)}개")
    input("Enter를 누르면 업로드를 시작합니다.")

    success = 0
    failed = 0

    for index, file_path in enumerate(files, start=1):
        try:
            destination = f"audio/{file_path.name}"

            blob = bucket.blob(destination)

            blob.upload_from_filename(
                str(file_path),
                content_type="audio/mpeg"
            )

            success += 1
            print(f"[{index}/{len(files)}] 업로드 완료: {file_path.name}")

        except Exception as e:
            failed += 1
            print(f"[{index}/{len(files)}] 실패: {file_path.name}")
            print(f"오류 내용: {e}")

    print("\n========== 업로드 결과 ==========")
    print(f"성공: {success}개")
    print(f"실패: {failed}개")
    print("================================")


if __name__ == "__main__":
    main()
