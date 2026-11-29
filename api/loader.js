'use strict';

// GET /loader.lua — loader que valida a key contra /api/loader/validate.
const { serveLoader } = require('../server');

module.exports = serveLoader;
