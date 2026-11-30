import {
  isPuzzleboxBoardParam,
  isPuzzleboxGame,
  isPuzzleboxOffset,
  parsePuzzleboxBoards,
} from "../../../src/lib/puzzlebox-api-rules";
import type { ApiRoute } from "../router";

/**
 * The puzzlebox group (docs/supabase-exit/STEP1_DESIGN.md 9.5): the rankings, the player's standings
 * and run submission. Personal answers go only to /api/me and writes.
 */

const RUN_BODY_MAX_BYTES = 64 * 1024;

const leaderboardQuery = {
  game: isPuzzleboxGame,
  boards: (value: string) => parsePuzzleboxBoards(value) !== null,
  board: isPuzzleboxBoardParam,
  offset: isPuzzleboxOffset,
  around_me: (value: string) => value === "0" || value === "1",
};

export const puzzleboxRoutes: readonly ApiRoute[] = [
  {
    id: "read.puzzlebox.leaderboard",
    method: "GET",
    path: "/api/read/puzzlebox/leaderboard",
    group: "puzzlebox",
    access: "public",
    query: leaderboardQuery,
    rateLimit: "ip",
  },
  {
    id: "me.puzzlebox.leaderboard",
    method: "GET",
    path: "/api/me/puzzlebox/leaderboard",
    group: "puzzlebox",
    access: "me",
    query: leaderboardQuery,
  },
  {
    id: "me.puzzlebox.standings",
    method: "GET",
    path: "/api/me/puzzlebox/standings",
    group: "puzzlebox",
    access: "me",
    query: { game: isPuzzleboxGame, boards: (value: string) => parsePuzzleboxBoards(value) !== null },
  },
  {
    id: "write.puzzlebox.runs",
    method: "POST",
    path: "/api/write/puzzlebox/runs",
    group: "puzzlebox",
    access: "write",
    query: {},
    body: { maxBytes: RUN_BODY_MAX_BYTES },
  },
];
