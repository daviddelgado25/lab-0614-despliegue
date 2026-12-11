'use strict';

const express = require('express');
const os = require('os');

const app = express();
const PORT = Number.parseInt(process.env.PORT, 10) || 3000;

// La aplicación confía en el proxy inverso situado delante de ella.
app.set('trust proxy', 1);
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => {
  res.status(200).json({
    status: 'UP',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

app.get('/api/info', (req, res) => {
  res.status(200).json({
    modulo: '0614 - Despliegue de Aplicaciones Web',
    entorno: 'Laboratorio Integrador',
    hostname: os.hostname(),
    protocolo_recibido: req.protocol,
    ip_cliente_propagada: req.ip,
    headers: {
      host: req.headers.host,
      'x-forwarded-for': req.headers['x-forwarded-for'] || null,
      'x-forwarded-proto': req.headers['x-forwarded-proto'] || null
    }
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Servidor de aplicaciones ejecutándose en puerto ${PORT}`);
});