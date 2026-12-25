import { useEffect, useMemo, useRef, useState } from "react";
import Papa from "papaparse";
import { getDownloadURL, ref } from "firebase/storage";
import { storage } from "./firebase";
import "./App.css";

const CSV_URL =
  "https://docs.google.com/spreadsheets/d/e/2PACX-1vTCWS6rf28jY9UF9769EHf-FSghrW_Fgre5SG0aOHNuKQ9ic7EFJsdei_lgI19ZtRAp9BCUvXVrlUuG/pub?gid=0&single=true&output=csv";

type Word = {
  id: string;
  language: string;
  word: string;
  meaning: string;
  example: string;
  exampleMeaning: string;
  audio: string;
  wordAudio: string;
  meaningAudio: string;
  sentenceAudio: string;
  sentenceMeaningAudio: string;
  month: string;
};

type StudyRecord = {
  count: number;
  lastStudied: string;
};

type AudioItem = {
  key: string;
  path: string;
  wordId?: string;
  targetIndex?: number;
};

const BOOKMARK_KEY = "myVocabularyBookmarks";
const RECORD_KEY = "myVocabularyStudyRecords";
const POSITION_KEY = "myVocabularyPositions";

function getSaved<T>(key: string, fallback: T): T {
  try {
    const saved = localStorage.getItem(key);
    return saved ? JSON.parse(saved) : fallback;
  } catch {
    return fallback;
  }
}

function App() {
  const [words, setWords] = useState<Word[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [month, setMonth] = useState("");
  const [language, setLanguage] = useState("English");
  const [index, setIndex] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);

  const [bookmarks, setBookmarks] = useState<string[]>(
    () => getSaved(BOOKMARK_KEY, [])
  );

  const [records, setRecords] = useState<Record<string, StudyRecord>>(
    () => getSaved(RECORD_KEY, {})
  );

  const [positions, setPositions] = useState<Record<string, number>>(
    () => getSaved(POSITION_KEY, {})
  );

  const [bookmarkMode, setBookmarkMode] = useState(false);

  // 오디오 상태
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const queueRef = useRef<AudioItem[]>([]);
  const queueIndexRef = useRef(0);
  const modeRef = useRef<"single" | "sequence" | "idle">("idle");
  const playbackSessionRef = useRef(0);
  const nextAudioTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isAutoNavigationRef = useRef(false);

  const [activeAudio, setActiveAudio] = useState("");
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isWordbookMode, setIsWordbookMode] = useState(false);
  const [wordbookProgress, setWordbookProgress] = useState("");

  // Google Sheets 데이터 불러오기
  useEffect(() => {
    Papa.parse(CSV_URL, {
      download: true,
      header: true,
      skipEmptyLines: true,

      complete: (result) => {
        const parsed: Word[] = (
          result.data as Record<string, string>[]
        )
          .map((row) => ({
            id: row.ID?.trim() || "",
            language: row.Language?.trim() || "",
            word: row.Word?.trim() || "",
            meaning: row.Meaning?.trim() || "",
            example: row.Example?.trim() || "",
            exampleMeaning: row["Example Meaning"]?.trim() || "",
            audio: row.Audio?.trim() || "",
            wordAudio: row["Word Audio"]?.trim() || "",
            meaningAudio: row["Meaning Audio"]?.trim() || "",
            sentenceAudio: row["Sentence Audio"]?.trim() || "",
            sentenceMeaningAudio:
              row["Sentence Meaning Audio"]?.trim() || "",
            month: row.Month?.trim() || "",
          }))
          .filter((item) => item.word && item.meaning);

        setWords(parsed);

        const availableMonths = [
          ...new Set(parsed.map((item) => item.month)),
        ]
          .filter(Boolean)
          .sort()
          .reverse();

        if (availableMonths.length > 0) {
          setMonth(availableMonths[0]);
        }

        setLoading(false);
      },

      error: () => {
        setError("단어 데이터를 불러오지 못했습니다.");
        setLoading(false);
      },
    });
  }, []);

  // 데이터 저장
  useEffect(() => {
    localStorage.setItem(BOOKMARK_KEY, JSON.stringify(bookmarks));
  }, [bookmarks]);

  useEffect(() => {
    localStorage.setItem(RECORD_KEY, JSON.stringify(records));
  }, [records]);

  useEffect(() => {
    localStorage.setItem(POSITION_KEY, JSON.stringify(positions));
  }, [positions]);

  // 오디오 종료 처리: 오디오 요소가 실제 화면에 렌더링된 뒤 이벤트를 연결한다.
  // 초기 로딩 중에는 컴포넌트가 일찍 return하므로 audio 요소가 아직 없을 수 있다.
  useEffect(() => {
    if (loading) return;

    const audio = audioRef.current;
    if (!audio) return;

    const handleEnded = () => {
      if (modeRef.current !== "sequence") return;

      const session = playbackSessionRef.current;
      queueIndexRef.current += 1;

      if (queueIndexRef.current < queueRef.current.length) {
        if (nextAudioTimerRef.current) {
          clearTimeout(nextAudioTimerRef.current);
        }

        nextAudioTimerRef.current = setTimeout(() => {
          if (session === playbackSessionRef.current) {
            void playNextAudio(session);
          }
        }, 1000);
      } else {
        stopAudio();
      }
    };

    const handleError = () => {
      // src를 비우는 정지 동작에서 발생한 오래된 오류는 무시한다.
      if (modeRef.current === "idle" || !audio.src) return;

      console.error("오디오 재생 오류:", {
        url: audio.currentSrc || audio.src,
        mediaError: audio.error,
        code: audio.error?.code,
        message: audio.error?.message,
      });
      stopAudio();
      alert("음성 재생에 실패했습니다. 개발자 도구 Console에서 실제 오디오 URL과 오류 코드를 확인해 주세요.");
    };

    audio.addEventListener("ended", handleEnded);
    audio.addEventListener("error", handleError);

    return () => {
      audio.removeEventListener("ended", handleEnded);
      audio.removeEventListener("error", handleError);
    };
  }, [loading]);

  // 오디오 다음 파일 재생
  const playNextAudio = async (
    session = playbackSessionRef.current
  ) => {
    if (session !== playbackSessionRef.current) return;

    const item = queueRef.current[queueIndexRef.current];

    if (!item) {
      stopAudio();
      return;
    }

    try {
      if (typeof item.targetIndex === "number") {
        if (item.targetIndex !== index) {
          isAutoNavigationRef.current = true;
          setIndex(item.targetIndex);
          setPositions((previous) => ({
            ...previous,
            [positionKey]: item.targetIndex as number,
          }));
        }

        // 단어 음성은 카드 앞면, 뜻·예문 음성은 카드 뒷면
        setShowAnswer(item.key !== "word");
      }

      if (item.wordId) {
        setWordbookProgress(`#${item.wordId}`);
      }

      const url = await getDownloadURL(ref(storage, item.path));

      // URL을 가져오는 동안 재생이 중단되거나 새 재생이 시작됐는지 확인
      if (
        session !== playbackSessionRef.current ||
        !audioRef.current
      ) {
        return;
      }

      audioRef.current.src = url;
      audioRef.current.load();
      setActiveAudio(item.key);

      await audioRef.current.play();

      if (session !== playbackSessionRef.current) return;

      setIsPlaying(true);
      setIsPaused(false);
    } catch (err) {
      if (session !== playbackSessionRef.current) return;

      console.error("Firebase 오디오 불러오기 실패:", err);
      stopAudio();
      alert("음성을 재생하지 못했습니다. Firebase Storage의 파일 경로와 파일명을 확인해 주세요.");
    }
  };

  // 개별 오디오 재생
  const playSingleAudio = async (path: string, key: string) => {
    stopAudio();

    const session = playbackSessionRef.current;
    modeRef.current = "single";
    queueRef.current = [{ path, key }];
    queueIndexRef.current = 0;

    await playNextAudio(session);
  };

  // 현재 단어 전체 듣기
  const playAllAudio = async () => {
    if (!currentWord) return;

    const paddedId = currentWord.id.padStart(3, "0");
    const items: AudioItem[] = showAnswer
      ? [
          { key: "meaning", path: `audio/meaning_${paddedId}.mp3`, targetIndex: index },
          { key: "sentence", path: `audio/sentence_${paddedId}.mp3`, targetIndex: index },
          {
            key: "sentenceMeaning",
            path: `audio/sentence_meaning_${paddedId}.mp3`,
            targetIndex: index,
          },
        ]
      : [
          { key: "word", path: `audio/word_${paddedId}.mp3`, targetIndex: index },
          { key: "meaning", path: `audio/meaning_${paddedId}.mp3`, targetIndex: index },
          { key: "sentence", path: `audio/sentence_${paddedId}.mp3`, targetIndex: index },
          {
            key: "sentenceMeaning",
            path: `audio/sentence_meaning_${paddedId}.mp3`,
            targetIndex: index,
          },
        ];

    stopAudio();
    const session = playbackSessionRef.current;
    setIsWordbookMode(false);
    setWordbookProgress("");
    modeRef.current = "sequence";
    queueRef.current = items;
    queueIndexRef.current = 0;

    await playNextAudio(session);
  };

  // 현재 카드부터 마지막 단어까지 듣기
  const playWordbookAudio = async () => {
    if (displayedWords.length === 0 || !currentWord) return;

    // 현재 카드의 위치부터 마지막 카드까지만 재생 목록에 포함
    const remainingWords = displayedWords.slice(index);

    const items: AudioItem[] = remainingWords.flatMap((word, offset) => {
      const paddedId = word.id.padStart(3, "0");
      const targetIndex = index + offset;

      return [
        {
          key: "word",
          path: `audio/word_${paddedId}.mp3`,
          wordId: word.id,
          targetIndex,
        },
        {
          key: "meaning",
          path: `audio/meaning_${paddedId}.mp3`,
          wordId: word.id,
          targetIndex,
        },
        {
          key: "sentence",
          path: `audio/sentence_${paddedId}.mp3`,
          wordId: word.id,
          targetIndex,
        },
        {
          key: "sentenceMeaning",
          path: `audio/sentence_meaning_${paddedId}.mp3`,
          wordId: word.id,
          targetIndex,
        },
      ];
    });

    stopAudio();
    const session = playbackSessionRef.current;
    setIsWordbookMode(true);
    setWordbookProgress(`#${currentWord.id}`);
    modeRef.current = "sequence";
    queueRef.current = items;
    queueIndexRef.current = 0;

    await playNextAudio(session);
  };

  // 정지
  const stopAudio = () => {
    playbackSessionRef.current += 1;

    if (nextAudioTimerRef.current) {
      clearTimeout(nextAudioTimerRef.current);
      nextAudioTimerRef.current = null;
    }

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      // src를 빈 문자열로 만들면 브라우저가 현재 페이지(localhost)를
      // 오디오 파일처럼 요청하면서 error 이벤트를 발생시킬 수 있다.
      // 다음 재생에서 새 Firebase URL로 교체하므로 여기서는 src를 유지한다.
    }

    queueRef.current = [];
    queueIndexRef.current = 0;
    modeRef.current = "idle";

    setActiveAudio("");
    setIsPlaying(false);
    setIsPaused(false);
    setIsWordbookMode(false);
    setWordbookProgress("");
  };

  // 일시정지 / 이어 듣기
  const togglePause = async () => {
    if (!audioRef.current) return;

    if (isPaused) {
      try {
        await audioRef.current.play();
        setIsPaused(false);
        setIsPlaying(true);
      } catch (err) {
        console.error(err);
      }
    } else {
      audioRef.current.pause();
      setIsPaused(true);
      setIsPlaying(false);
    }
  };

  // 단어 변경 시 오디오 정지
  useEffect(() => {
    if (isAutoNavigationRef.current) {
      isAutoNavigationRef.current = false;
      return;
    }

    stopAudio();
  }, [index, month, language, bookmarkMode]);

  // 월 목록
  const months = useMemo(
    () =>
      [...new Set(words.map((word) => word.month))]
        .filter(Boolean)
        .sort()
        .reverse(),
    [words]
  );

  const monthWords = words.filter(
    (word) => word.month === month
  );

  const languageWords = monthWords.filter(
    (word) =>
      word.language.toLowerCase() === language.toLowerCase()
  );

  const displayedWords = bookmarkMode
    ? languageWords.filter((word) =>
        bookmarks.includes(word.id)
      )
    : languageWords;

  const currentWord = displayedWords[index];

  const positionKey = `${month}_${language}_${bookmarkMode}`;

  // 월, 언어, 북마크 모드 변경
  useEffect(() => {
    setIndex(positions[positionKey] ?? 0);
    setShowAnswer(false);
  }, [positionKey]);

  // 데이터 수 변경에 따른 인덱스 보정
  useEffect(() => {
    if (displayedWords.length === 0) {
      setIndex(0);
    } else if (index >= displayedWords.length) {
      setIndex(0);
    }
  }, [displayedWords.length, index]);

  // 단어 이동
  const changeIndex = (newIndex: number) => {
    if (displayedWords.length === 0) return;

    const safeIndex =
      (newIndex + displayedWords.length) %
      displayedWords.length;

    setShowAnswer(false);
    setIndex(safeIndex);

    setPositions((previous) => ({
      ...previous,
      [positionKey]: safeIndex,
    }));
  };

  // 카드 뒤집기
  const flipCard = () => {
    if (!currentWord) return;

    if (!showAnswer) {
      setRecords((previous) => ({
        ...previous,
        [currentWord.id]: {
          count: (previous[currentWord.id]?.count || 0) + 1,
          lastStudied: new Date().toISOString(),
        },
      }));
    }

    setShowAnswer((previous) => !previous);
  };

  // 북마크
  const toggleBookmark = () => {
    if (!currentWord) return;

    setBookmarks((previous) =>
      previous.includes(currentWord.id)
        ? previous.filter((id) => id !== currentWord.id)
        : [...previous, currentWord.id]
    );
  };

  // 언어 변경
  const selectLanguage = (newLanguage: string) => {
    setLanguage(newLanguage);
    setBookmarkMode(false);
    setShowAnswer(false);
  };

  // 월 변경
  const selectMonth = (newMonth: string) => {
    setMonth(newMonth);
    setBookmarkMode(false);
    setShowAnswer(false);
  };

  // 랜덤
  const randomWord = () => {
    if (displayedWords.length < 2) return;

    let newIndex = index;

    while (newIndex === index) {
      newIndex = Math.floor(
        Math.random() * displayedWords.length
      );
    }

    changeIndex(newIndex);
  };

  // 북마크 모드
  const toggleBookmarkMode = () => {
    setBookmarkMode((previous) => !previous);
    setShowAnswer(false);
  };

  // 통계
  const totalStudied = Object.keys(records).filter(
    (id) => records[id].count > 0
  ).length;

  const monthlyStudied = monthWords.filter(
    (word) => records[word.id]?.count > 0
  ).length;

  const totalStudyCount = Object.values(records).reduce(
    (sum, record) => sum + record.count,
    0
  );

  if (loading) {
    return <div className="loading">Loading...</div>;
  }

  if (error) {
    return <div className="loading">{error}</div>;
  }

  return (
    <div className="app">
      <main className="main-content">

        {displayedWords.length === 0 ? (
          <div className="empty-state">
            {bookmarkMode
              ? "아직 북마크한 단어가 없습니다."
              : "이 카테고리에 단어가 없습니다."}
          </div>
        ) : currentWord ? (
          <>
            {/* 진행률 */}
            <section className="progress-section">
              <div className="progress-info">
                <span>VOCABULARY</span>
                <span>
                  {index + 1} / {displayedWords.length}
                </span>
              </div>

              <div className="progress-bar">
                <div
                  className="progress-fill"
                  style={{
                    width: `${
                      ((index + 1) / displayedWords.length) * 100
                    }%`,
                  }}
                />
              </div>
            </section>

            {/* 단어 카드 */}
            <section
              key={`${positionKey}_${currentWord.id}`}
              className={`word-card ${showAnswer ? "flipped" : ""}`}
            >
              <div className="card-inner">

                {/* 앞면 */}
                <div className="card-face card-front">
                  <div className="card-top">
                    <span className="card-label">
                      {language === "Spanish"
                        ? "ESPAÑOL"
                        : "ENGLISH"}
                    </span>

                    <div className="card-actions">
                      <span className="card-number">
                        #{currentWord.id}
                      </span>

                      <button
                        className={
                          bookmarks.includes(currentWord.id)
                            ? "bookmark-button saved"
                            : "bookmark-button"
                        }
                        onClick={toggleBookmark}
                        aria-label="Bookmark"
                      >
                        ★
                      </button>
                    </div>
                  </div>

                  <div className="word-display">
                    <h2>{currentWord.word}</h2>

                    <button
                      className={`audio-button ${
                        activeAudio === "word" ? "playing" : ""
                      }`}
                      onClick={() =>
                        playSingleAudio(
                          `audio/word_${currentWord.id.padStart(3, "0")}.mp3`,
                          "word"
                        )
                      }
                      aria-label="Play word"
                    >
                      ▶
                    </button>
                  </div>

                  <button
                    className="flip-hint"
                    onClick={flipCard}
                  >
                    Show meaning
                  </button>
                </div>

                {/* 뒷면 */}
                <div className="card-face card-back">
                  <div className="card-top">
                    <span className="card-label">MEANING</span>
                    <span className="card-number">
                      #{currentWord.id}
                    </span>
                  </div>

                  <div className="back-content">

                    <div className="audio-row">
                      <h3>{currentWord.meaning}</h3>

                      <button
                        className={`audio-button ${
                          activeAudio === "meaning" ? "playing" : ""
                        }`}
                        onClick={() =>
                          playSingleAudio(
                            `audio/meaning_${currentWord.id.padStart(3, "0")}.mp3`,
                            "meaning"
                          )
                        }
                        aria-label="Play meaning"
                      >
                        ▶
                      </button>
                    </div>

                    {currentWord.example && (
                      <div className="example-section">

                        <div className="audio-row">
                          <p className="example">
                            {currentWord.example}
                          </p>

                          <button
                            className={`audio-button small ${
                              activeAudio === "sentence"
                                ? "playing"
                                : ""
                            }`}
                            onClick={() =>
                              playSingleAudio(
                                `audio/sentence_${currentWord.id.padStart(3, "0")}.mp3`,
                                "sentence"
                              )
                            }
                            aria-label="Play example"
                          >
                            ▶
                          </button>
                        </div>

                        {currentWord.exampleMeaning && (
                          <div className="audio-row">
                            <p className="example-meaning">
                              {currentWord.exampleMeaning}
                            </p>

                            <button
                              className={`audio-button small ${
                                activeAudio === "sentenceMeaning"
                                  ? "playing"
                                  : ""
                              }`}
                              onClick={() =>
                                playSingleAudio(
                                  `audio/sentence_meaning_${currentWord.id.padStart(3, "0")}.mp3`,
                                  "sentenceMeaning"
                                )
                              }
                              aria-label="Play example meaning"
                            >
                              ▶
                            </button>
                          </div>
                        )}

                      </div>
                    )}
                  </div>

                  <button
                    className="back-word-button"
                    onClick={flipCard}
                  >
                    {currentWord.word}
                  </button>
                </div>

              </div>
            </section>

            {/* 전체 듣기 */}
            <section className="audio-controls">
              <button
                className="listen-all-button"
                onClick={playAllAudio}
              >
                ▶ Listen All
              </button>

              <button
                className="listen-all-button"
                onClick={playWordbookAudio}
              >
                ▶ Play Wordbook
              </button>

              {isWordbookMode && (isPlaying || isPaused) ? (
                <span className="wordbook-progress">
                  Playing {wordbookProgress} · {Math.floor(queueIndexRef.current / 4) + 1} / {displayedWords.length}
                </span>
              ) : null}

              {isPlaying || isPaused ? (
                <>
                  <button
                    className="audio-control-button"
                    onClick={togglePause}
                  >
                    {isPaused ? "▶ Resume" : "Ⅱ Pause"}
                  </button>

                  <button
                    className="audio-control-button"
                    onClick={stopAudio}
                  >
                    ■ Stop
                  </button>
                </>
              ) : null}
            </section>

            {/* 이전 / 다음 */}
            <section className="navigation">
              <button
                className="previous-button"
                onClick={() => changeIndex(index - 1)}
              >
                ← Previous
              </button>

              <button
                className="next-button"
                onClick={() => changeIndex(index + 1)}
              >
                Next →
              </button>
            </section>
          </>
        ) : null}

        {/* 하단 메뉴 */}
        <section className="bottom-controls">

          <div className="month-selector">
            {months.map((item) => (
              <button
                key={item}
                className={month === item ? "active" : ""}
                onClick={() => selectMonth(item)}
              >
                {item}
              </button>
            ))}
          </div>

          <div className="language-selector">
            <button
              className={language === "English" ? "active" : ""}
              onClick={() => selectLanguage("English")}
            >
              English
            </button>

            <button
              className={language === "Spanish" ? "active" : ""}
              onClick={() => selectLanguage("Spanish")}
            >
              Español
            </button>
          </div>

          <div className="toolbar">
            <button
              className={
                bookmarkMode
                  ? "tool-button active"
                  : "tool-button"
              }
              onClick={toggleBookmarkMode}
            >
              ★ Bookmarks
            </button>

            <button
              className="tool-button"
              onClick={randomWord}
            >
              🔀 Random
            </button>
          </div>
        </section>

        {/* 통계 */}
        <section className="stats">
          <div>
            <span>MONTHLY STUDIED</span>
            <strong>
              {monthlyStudied} / {monthWords.length}
            </strong>
          </div>

          <div>
            <span>TOTAL STUDIED</span>
            <strong>{totalStudied}</strong>
          </div>

          <div>
            <span>STUDY COUNT</span>
            <strong>{totalStudyCount}</strong>
          </div>
        </section>

        <section className="study-summary">
          <div>
            <span>BOOKMARKED WORDS</span>
            <strong>{bookmarks.length}</strong>
          </div>

          <div>
            <span>ALL WORDS</span>
            <strong>{words.length}</strong>
          </div>
        </section>

      </main>

      <audio ref={audioRef} />
    </div>
  );
}

export default App;