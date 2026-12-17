// The member and tracking routes run in the same Worker as the existing auth API.
window.SHROOMBERG_MEMBER_CONFIG = Object.freeze({ apiUrl: window.SHROOMBERG_WORKER_CONFIG?.apiUrl || 'https://api.shroomberg.com' });
