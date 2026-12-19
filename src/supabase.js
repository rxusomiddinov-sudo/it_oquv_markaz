// Zero-dependency Supabase REST & Storage client (Node 18+/24 native fetch)
// Faqat SUPABASE_URL va SUPABASE_SERVICE_ROLE_KEY berilganda faollashadi.

function getSupabaseConfig() {
  const url = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  const bucket = process.env.SUPABASE_STORAGE_BUCKET || 'uploads';
  return { url, serviceKey, bucket, enabled: Boolean(url && serviceKey) };
}

function isSupabaseEnabled() {
  return getSupabaseConfig().enabled;
}

async function supabaseFetch(endpoint, options = {}) {
  const { url, serviceKey } = getSupabaseConfig();
  if (!url || !serviceKey) {
    throw new Error('SUPABASE_URL yoki SUPABASE_SERVICE_ROLE_KEY sozlanmagan');
  }

  const headers = {
    apikey: serviceKey,
    ...(options.headers || {}),
  };
  // Legacy JWT service_role keys need Bearer header; new sb_secret_ keys work with apikey header
  if (!serviceKey.startsWith('sb_')) {
    headers.Authorization = `Bearer ${serviceKey}`;
  } else if (!headers.Authorization) {
    headers.Authorization = `Bearer ${serviceKey}`;
  }

  const res = await fetch(`${url}${endpoint}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    const text = await res.text().catch(() => '');
    throw new Error(`Supabase xatoligi (${res.status}): ${text}`);
  }

  const ct = res.headers.get('content-type') || '';
  return ct.includes('application/json') ? res.json() : res.text();
}

async function supabaseRest(table, method = 'GET', { query = '', body = null, prefer = 'return=representation' } = {}) {
  const endpoint = `/rest/v1/${table}${query ? `?${query}` : ''}`;
  return supabaseFetch(endpoint, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Prefer: prefer,
    },
    body: body !== null ? JSON.stringify(body) : undefined,
  });
}

async function uploadToSupabaseStorage(filename, buffer, mimeType) {
  const { url, bucket } = getSupabaseConfig();
  const safePath = `${Date.now()}-${filename}`;
  await supabaseFetch(`/storage/v1/object/${bucket}/${safePath}`, {
    method: 'POST',
    headers: {
      'Content-Type': mimeType,
      'x-upsert': 'true',
    },
    body: buffer,
  });
  return `${url}/storage/v1/object/public/${bucket}/${safePath}`;
}

module.exports = {
  getSupabaseConfig,
  isSupabaseEnabled,
  supabaseFetch,
  supabaseRest,
  uploadToSupabaseStorage,
};
