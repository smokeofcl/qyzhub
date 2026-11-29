'use strict';

// Entrada catch-all da Vercel para /api/*.
// Ex.: api/[...path].js responde /api/site, /api/admin/keys, etc.
const { handler } = require('../server');

module.exports = handler;
