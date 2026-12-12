// Vercel serverless function: accounts with a password, and the cloud save.
//   POST /api/account { action: 'signup', name, password, profile? } -> { token, name, uid }
//   POST /api/account { action: 'login', name, password }            -> { token, name, uid, save }
//   POST /api/account { action: 'save', profile }        (Bearer)     -> { ok, at }
//   POST /api/account { action: 'password', password, newPassword } (Bearer) -> { ok }
//   GET  /api/account                                     (Bearer)     -> { name, uid, save }
'use strict';

const { handler } = require('../lib/vercel-http');

module.exports = handler('account', 128 * 1024);
