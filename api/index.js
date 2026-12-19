// Vercel Serverless Function — barcha /api/* so'rovlari shu yerdan Supabase ga boradi.
const { loadEnvFile } = require('../src/env');
loadEnvFile();

const { handleSupabaseApiRequest } = require('../src/api-supabase');
const { sendError } = require('../src/helpers');

module.exports = async (req, res) => {
  try {
    await handleSupabaseApiRequest(req, res);
  } catch (err) {
    console.error('Vercel API error:', err);
    if (!res.headersSent) {
      sendError(res, 500, err.message || 'Ichki server xatoligi');
    }
  }
};
