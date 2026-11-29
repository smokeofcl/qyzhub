'use strict';

// GET /script e /script.txt — mensagem fixa, nunca o script original.
const { serveScript } = require('../server');

module.exports = serveScript;
