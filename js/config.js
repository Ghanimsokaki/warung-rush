// Game configuration. Edit this file to point the public leaderboard somewhere else.
//
// leaderboardUrl: the endpoint used for the shared, public leaderboard.
//   - "/api/scores" works when the game is served by `npm start` (server.js).
//   - Set it to a full URL (e.g. "https://my-server.example.com/api/scores") if the
//     game is hosted somewhere static and the API lives elsewhere (that server
//     must allow CORS; server.js does).
//   - Set it to "" to turn the public leaderboard off (local IndexedDB only).
window.WR_CONFIG = {
  leaderboardUrl: '/api/scores',
};
