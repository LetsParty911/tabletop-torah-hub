import audioUrl from "@/assets/songs/yesimcha-elokim-vayechi.mp3";
import squareCoverUrl from "@/assets/songs/yesimcha-elokim-square.jpg";
import wideCoverUrl from "@/assets/songs/yesimcha-elokim-wide.jpg";

export const FEATURED_SONG = {
  /** Names this song in listening reports. Give every new song its own: title, parsha and year. */
  id: "yesimcha-elokim-vayechi-5787",
  title: "Yesimcha Elokim",
  parsha: "Parshas Vayechi",
  year: 5787,
  /** The homepage banner shows only while this Shabbos is the upcoming reading. */
  readingDate: "2026-12-26",
  durationSeconds: 228,
  audioUrl,
  squareCoverUrl,
  wideCoverUrl,
  downloadName: "Yesimcha Elokim - Torah For The Table.mp3",
} as const;

export const FEATURED_SONG_LYRICS: ReadonlyArray<{ label: string; lines: ReadonlyArray<string> }> = [
  {"label": "Verse 1", "lines": ["As Yaakov's days drew to a close,", "He called his children near.", "He blessed them for the road ahead,", "With words we still hold dear."]},
  {"label": "", "lines": ["He crossed his hands and blessed the boys,", "With wisdom from above.", "A bracha time could never dim,", "A timeless gift of love."]},
  {"label": "Pre-Chorus", "lines": ["Across the years, across the lands,", "From loving hearts to loving hands,", "Through every joy and every pain,", "We sing those sacred words again."]},
  {"label": "Chorus", "lines": ["Becha yevarech Yisroel,", "Yesimcha Elokim,", "K'Ephraim v'chiMenashe,", "L'dor vador, we sing."]},
  {"label": "", "lines": ["One people, one eternal song,", "The faith that keeps our spirit strong.", "Though centuries have come and gone,", "The bracha lives,", "The bracha lives on."]},
  {"label": "Verse 2", "lines": ["Two brothers lived in Mitzrayim,", "With faith that stood the test.", "They held the teachings of their home,", "And knew how they were blessed."]},
  {"label": "", "lines": ["Though far from Eretz Yisroel,", "They kept their fathers' ways.", "Their legacy lives on in us,", "Throughout our nights and days."]},
  {"label": "Pre-Chorus", "lines": ["Across the years, across the lands,", "From loving hearts to loving hands,", "Through every joy and every pain,", "We sing those sacred words again."]},
  {"label": "Chorus", "lines": ["Becha yevarech Yisroel,", "Yesimcha Elokim,", "K'Ephraim v'chiMenashe,", "L'dor vador, we sing."]},
  {"label": "", "lines": ["One people, one eternal song,", "The faith that keeps our spirit strong.", "Though centuries have come and gone,", "The bracha lives,", "The bracha lives on."]},
  {"label": "Bridge", "lines": ["As Shabbos candles softly glow,", "We draw our children near.", "The words our fathers spoke to us,", "Are words they now will hear."]},
  {"label": "", "lines": ["And when their children gather round,", "In years we've yet to see,", "Those sacred words will rise again,", "Just as they did for me."]},
  {"label": "", "lines": ["Chazak, chazak, v'nischazek,", "Together we are strong.", "We turn the page of Bereishis,", "And Torah leads us on."]},
  {"label": "Final Chorus", "lines": ["Becha yevarech Yisroel,", "Yesimcha Elokim,", "K'Ephraim v'chiMenashe,", "L'dor vador, we sing."]},
  {"label": "", "lines": ["One people, one eternal song,", "The faith that keeps our spirit strong.", "Though centuries have come and gone,", "The bracha lives,", "The bracha lives on!"]},
  {"label": "Outro", "lines": ["L'dor vador,", "Forevermore.", "The bracha lives,", "The bracha lives on."]},
  {"label": "", "lines": ["Becha yevarech Yisroel."]},
];

export function formatSongTime(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  return Math.floor(whole / 60) + ":" + String(whole % 60).padStart(2, "0");
}
