import { useEffect, useMemo, useState } from "react";
import Papa from "papaparse";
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
  month: string;
};

type StudyRecord = {
  count: number;
  lastStudied: string;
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
            language:
              row.Language?.trim() === "Español"
                ? "Spanish"
                : row.Language?.trim() || "",
            word: row.Word?.trim() || "",
            meaning: row.Meaning?.trim() || "",
            example: row.Example?.trim() || "",
            exampleMeaning: row["Example Meaning"]?.trim() || "",
            audio: row.Audio?.trim() || "",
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

  // 단어 수 변경에 따른 인덱스 보정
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
                      {language.toUpperCase()}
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

                  <button
                    className="word-display"
                    onClick={flipCard}
                    aria-label="Show meaning"
                  >
                    <h2>{currentWord.word}</h2>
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
                    <h3>{currentWord.meaning}</h3>

                    {currentWord.example && (
                      <div className="example-section">
                        <p className="example">
                          {currentWord.example}
                        </p>

                        {currentWord.exampleMeaning && (
                          <p className="example-meaning">
                            {currentWord.exampleMeaning}
                          </p>
                        )}
                      </div>
                    )}

                    {currentWord.audio && (
                      <audio
                        controls
                        src={currentWord.audio}
                        className="audio-player"
                        onClick={(event) => event.stopPropagation()}
                      />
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
              Spanish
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
    </div>
  );
}

export default App;
