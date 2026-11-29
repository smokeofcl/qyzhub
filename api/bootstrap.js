'use strict';

// GET /qyzhub.luau e /bootstrap.lua — bootstrap público, sem o script original.
const { serveBootstrap } = require('../server');

module.exports = serveBootstrap;
