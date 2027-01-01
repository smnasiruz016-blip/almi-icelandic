// WHAT THE COURSE HOLDS NOW, in one place. Every count comes from the served lessons and every limit from the code that enforces it, so no
// page can promise more than a learner gets (scripts/gates/teach-gate.mts, part "honesty").
import { DAILY_TURNS } from "@/teach/engine/cap";
import { LESSONS, LESSONS_IN, REVIEW_ID } from "./product";

export const COURSE_IN = LESSONS_IN;
export const LESSON_COUNT = LESSONS.lessons.filter((l) => l.kind !== "review").length;
export const COURSE_LINE = `Icelandic course for beginners: ${LESSON_COUNT} A1 lessons with audio${REVIEW_ID ? " and one review lesson" : ""}, explained in English, Roman Urdu or Arabic`;
export const TALK_LINE = `Conversation practice with the AI teacher in the course: up to ${DAILY_TURNS} messages a day`;
/** Said wherever somebody may buy or begin: there is one level, and who wrote it. */
export const ONLY_A1 = "The course has only the A1 (beginner) level for now. Lessons for A2 and B1 do not exist yet. AI-written, AI-reviewed.";
