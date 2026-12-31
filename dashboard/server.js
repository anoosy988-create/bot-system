const express = require('express');
const session = require('express-session');
const crypto = require('crypto');
const https = require('https');
const fs = require('fs');
const path = require('path');

const tickets = require('../tickets.js');

const SESSION_TTL = 7 * 24 * 60 * 60 * 1000;   // ط£ط³ط¨ظˆط¹
const OAUTH_STATE_TTL = 10 * 60 * 1000;   // 10 ط¯ظ‚ط§ط¦ظ‚
const SERVERS_CACHE_TTL = 30 * 60 * 1000;      // 30 ط¯ظ‚ظٹظ‚ط©

    const DISCORD_API = 'https://discord.com/api/v10';
    const DISCORD_OAUTH_URL = 'https://discord.com/oauth2/authorize';

// ط§ظ„طµظ„ط§ط­ظٹط§طھ ط§ظ„ظ…ط·ظ„ظˆط¨ط© ظ„ظ„ط¯ط®ظˆظ„: identify + guilds (ظ„ط¬ظ„ط¨ ظ‚ط§ط¦ظ…ط© ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…)
const OAUTH_SCOPES = 'identify guilds';

// طµظ„ط§ط­ظٹط© Administrator ظپظٹ ط¯ظٹط³ظƒظˆط±ط¯ (bit 3 = 0x8) â€” ط§ظ„ط¨طھ ط§ظ„ظ„ظٹ ظ†ظپظ„طھط± ط¹ظ„ظٹظ‡
const PERM_ADMINISTRATOR = 0x8;


// ط§ظ„ط¹ظ‚ظˆط¨ط§طھ ط§ظ„ظ…ط³ظ…ظˆط­ط© ظ„ظƒظ„ ظ…ظ‚ظٹط§ط³ ط­ظ…ط§ظٹط© (ظ†ظپط³ظ‡ط§ ظپظٹ index.js)
const PROTECTION_ACTIONS = ['ban', 'kick', 'timeout', 'jail', 'removeroles'];

// âڑ، ط£ظˆط§ظ…ط± ط§ظ„ط§ط®طھطµط§ط±ط§طھ ط§ظ„ظ„ظٹ طھظ‚ط¯ط± طھظ†ظپظژظ‘ط° ط¹ظ‚ظˆط¨ط© ط¹ظ„ظ‰ ط¹ط¶ظˆ (ظ†ظپط³ظ‡ط§ ظپظٹ index.js/app.js)
const PUNISH_SHORTCUT_COMMANDS = ['ban', 'kick', 'timeout', 'jail'];

const SESSION_COOKIE_NAME = 'dash.sid';

// ط§ظ„ظ…ظ‡ظ„ط© ظ‚ط¨ظ„ ظ…ط§ ظ†ط¹ظٹط¯ ط¬ظ„ط¨ ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ… ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯
const OAUTH_GUILDS_TTL = 30 * 60 * 1000;     // 30 ط¯ظ‚ظٹظ‚ط©

// ======================================================
// ط´ط¨ظƒط© ط£ظ…ط§ظ† ظ„ظ…ظ„ظپ .env
// ط¨ط¹ط¶ ط§ظ„ط§ط³طھط¶ط§ظپط§طھ ظ…ط§ طھط­ظ…ظ„ dotenv ظ‚ط¨ظ„ طھط±ظƒظٹط¨ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯طŒ ظپظٹط·ظ„ط¹
// "طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ظ…ظˆ ظ…ظپط¹ظ‘ظ„" ظˆط§ظ„ط¹ظ…ظٹظ„ ظ…ظˆط¬ظˆط¯ ظپط¹ظ„ط§ظ‹ ط¨ط§ظ„ط§ط³طھط¶ط§ظپط©.
// ظ†ظ‚ط±ط£ ط§ظ„ظ…ظ„ظپ ourselves â€” ظˆظ†ظ…ظ„ط£ ط§ظ„ظ†ط§ظ‚طµ ظپظ‚ط· (ظ…ط§ ظ†ظƒطھط¨ ظپظˆظ‚ ط£ظٹ ظ…طھط؛ظٹظ‘ط± ظ…ظˆط¬ظˆط¯).
// ======================================================
const ENV_FALLBACK_KEYS = [
    'DASHBOARD_CLIENT_ID',
    'DASHBOARD_CLIENT_SECRET',
    'CLIENT_ID',
    'CLIENT_SECRET',
    'DISCORD_CLIENT_ID',
    'DISCORD_CLIENT_SECRET',
    'OAUTH_CLIENT_ID',
    'OAUTH_CLIENT_SECRET',
    'DASHBOARD_REDIRECT_URI'
];

let envFileCache = null;

function envFileValues() {
    if (envFileCache) return envFileCache;

    envFileCache = {};

    // طھظ‚ط¯ط± طھظˆظ‚ظپ ظ‚ط±ط§ط،ط© ظ…ظ„ظپ .env ط¨ظ€ DASHBOARD_ENV_FILE=0 (ط§ط®طھط¨ط§ط±ط§طھ / ط§ط³طھط¶ط§ظپط©)
    if (/^(0|false|no|off)$/i.test(String(process.env.DASHBOARD_ENV_FILE || ''))) return envFileCache;

    try {
        const envPath = path.join(__dirname, '..', '.env');
        if (!fs.existsSync(envPath)) return envFileCache;

        const raw = fs.readFileSync(envPath, 'utf8');

        for (const line of raw.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;

            const eq = trimmed.indexOf('=');
            if (eq === -1) continue;

            const key = trimmed.slice(0, eq).trim();
            if (!ENV_FALLBACK_KEYS.includes(key)) continue;

            let value = trimmed.slice(eq + 1).trim();
            const quoted =
                (value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'"));

            if (quoted) value = value.slice(1, -1);
            if (value) envFileCache[key] = value;
        }
    } catch {}

    return envFileCache;
}

// ط£ظˆظ„ظˆظٹط©: ظ…طھط؛ظٹظ‘ط±ط§طھ ط§ظ„ط¹ظ…ظ„ظٹط© (ط§ظ„ط§ط³طھط¶ط§ظپط©) â†’ ظ…ظ„ظپ .env
function envValue(...keys) {
    for (const key of keys) {
        const value = String(process.env[key] || '').trim();
        if (value) return value;
    }

    const fromFile = envFileValues();
    for (const key of keys) {
        if (fromFile[key]) return fromFile[key];
    }

    return '';
}

function isSnowflake(value) {
    return /^\d{15,21}$/.test(String(value || '').trim());
}

const sessions = new Map();                    // token -> { userId, createdAt }
const serversCache = new Map();                // userId -> { guilds, cachedAt }
const oauthStates = new Map();                 // state -> { createdAt }
const accessCache = new Map();                 // userId -> { revoked, at }
const ACCESS_CACHE_TTL = 15 * 1000;            // 15 ط«ط§ظ†ظٹط©

// ======================================================
// ظپظ„طھط±ط© ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…: ظ†ظڈط¨ظ‚ظٹ ط³ظٹط±ظپط±ط§طھ Administrator ظپظ‚ط·
// ط§ظ„ط¹ظ…ظ„ظٹط© ط§ظ„ظ…ط·ظ„ظˆط¨ط©: (guild.permissions & 0x8) === 0x8
// ======================================================
function filterAdminGuilds(rawGuilds) {
    if (!Array.isArray(rawGuilds)) return [];

    return rawGuilds
        .filter(g => g && (g.owner === true || (Number(g.permissions) & PERM_ADMINISTRATOR) === PERM_ADMINISTRATOR))
        .map(g => ({
            id: String(g.id),
            name: g.name || 'ط³ظٹط±ظپط±',
            icon: g.icon ? `https://cdn.discordapp.com/icons/${g.id}/${g.icon}.png?size=256` : null,
            owner: g.owner === true,
            permissions: String(g.permissions ?? '0'),
            hasAdministrator: (Number(g.permissions) & PERM_ADMINISTRATOR) === PERM_ADMINISTRATOR,
            // ط£ط¹ط¯ط§ط¯ طھظ‚ط±ظٹط¨ظٹط© ظٹط±ط³ظ„ظ‡ط§ ط¯ظٹط³ظƒظˆط±ط¯ ظ…ط¹ ظ‚ط§ط¦ظ…ط© ط§ظ„ط³ظٹط±ظپط±ط§طھ
            approximate_member_count: Number.isFinite(g.approximate_member_count) ? g.approximate_member_count : null,
            approximate_presence_count: Number.isFinite(g.approximate_presence_count) ? g.approximate_presence_count : null
        }));
}

// ======================================================
// ط§ظ„ط¬ظ„ط³ط§طھ: ظƒظˆظƒظٹ ظ…ظˆظ‚ظ‘ط¹ ظٹط¨ظ‚ظ‰ ظپط¹ظ‘ط§ظ„ ط­طھظ‰ ط¨ط¹ط¯ ط¥ط¹ط§ط¯ط© طھط´ط؛ظٹظ„ ط§ظ„ط¨ظˆطھ
// ======================================================

// ظ…ظپطھط§ط­ طھظˆظ‚ظٹط¹ ط§ظ„ط¬ظ„ط³ط§طھ: ظٹظڈظ‚ط±ط£ ظ…ظ† .env ط£ظˆ ظٹظڈظˆظ„ظژظ‘ط¯ ط¹ط´ظˆط§ط¦ظٹط§ظ‹ ظ…ط±ط© ظˆط§ط­ط¯ط© ط¹ظ†ط¯ ط§ظ„طھط´ط؛ظٹظ„
const EPHEMERAL_SESSION_SECRET = crypto.randomBytes(32).toString('hex');

function sessionSecret() {
    return String(
        process.env.SESSION_SECRET ||
        process.env.DASHBOARD_CLIENT_SECRET ||
        process.env.CLIENT_SECRET ||
        process.env.DISCORD_CLIENT_SECRET ||
        EPHEMERAL_SESSION_SECRET
    );
}

function signToken(payload) {
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sig = crypto.createHmac('sha256', sessionSecret()).update(body).digest('base64url');
    return `${body}.${sig}`;
}

function verifyToken(token) {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;

    const [body, sig] = token.split('.');
    const expected = crypto.createHmac('sha256', sessionSecret()).update(body).digest('base64url');

    const given = Buffer.from(String(sig || ''));
    const real = Buffer.from(expected);
    if (given.length !== real.length || !crypto.timingSafeEqual(given, real)) return null;

    try {
        const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
        if (!payload?.userId || !payload?.at) return null;
        if (Date.now() - payload.at > SESSION_TTL) return null;
        return { userId: String(payload.userId), createdAt: payload.at };
    } catch {
        return null;
    }
}

function hasSession(req) {
    // 1) ط§ظ„ط¬ظ„ط³ط© ط§ظ„ط£ط³ط§ط³ظٹط©: express-session
    const data = req?.session?.user;
    if (data?.userId) {
        return { token: null, userId: String(data.userId), guilds: data.guilds || [] };
    }

    // 2) ظƒظˆظƒظٹ ظ…ظˆظ‚ظ‘ط¹ ظ‚ط¯ظٹظ… (ط¬ظ„ط³ط§طھ ظ…ط§ ظ‚ط¨ظ„ express-session) â†’ ظ†ظ†ظ‚ظ„ظ‡ ظ„ظ„ط¬ظ„ط³ط© ط§ظ„ط¬ط¯ظٹط¯ط©
    const token = parseCookies(req).dash_session;
    if (!token) return null;

    const signed = verifyToken(token);
    if (!signed) return null;

    sessions.set(token, { userId: signed.userId, createdAt: signed.createdAt });

    if (req?.session) {
        req.session.user = { userId: signed.userId, guilds: [], via: 'migrated' };
    }

    return { token, userId: signed.userId, guilds: [] };
}

function parseCookies(req) {
    const out = {};
    const header = req.headers.cookie || '';
    for (const part of header.split(';')) {
        const i = part.indexOf('=');
        if (i === -1) continue;
        out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
    }
    return out;
}

// ط·ظ„ط¨ JSON ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯ ط¹ط¨ط± HTTPS
// form: true â†’ ظٹط±ط³ظ„ ط§ظ„ط¨ظٹط§ظ†ط§طھ application/x-www-form-urlencoded (ط§ظ„ظ…ط·ظ„ظˆط¨ ظ„ظ†ظ‚ط·ط© oauth2/token)
function discordRequest(url, { method = 'GET', body = null, headers = {}, form = false } = {}) {
    return new Promise((resolve, reject) => {
        let parsed;
        try {
            parsed = new URL(url);
        } catch {
            reject(new Error('ط±ط§ط¨ط· ط؛ظٹط± طµط§ظ„ط­'));
            return;
        }

        const isForm = form === true;
        const payload = body
            ? Buffer.from(isForm
                ? Object.entries(body)
                    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v ?? '')}`)
                    .join('&')
                : JSON.stringify(body))
            : null;

        const request = https.request(
            {
                method,
                hostname: parsed.hostname,
                path: `${parsed.pathname}${parsed.search}`,
                headers: {
                    'Content-Type': isForm
                        ? 'application/x-www-form-urlencoded'
                        : 'application/json',
                    'User-Agent': 'CypherDashboard/1.0',
                    ...(payload ? { 'Content-Length': payload.length } : {}),
                    ...headers
                }
            },
            response => {
                const chunks = [];
                response.on('data', chunk => chunks.push(chunk));
                response.on('end', () => {
                    const raw = Buffer.concat(chunks).toString('utf8');
                    let data = null;
                    try { data = raw ? JSON.parse(raw) : null; } catch {}
                    if (Number(response.statusCode) >= 400) {
                        reject(new Error(data?.error_description || data?.error || `Discord ${response.statusCode}`));
                        return;
                    }
                    resolve(data);
                });
            }
        );

        request.setTimeout(10000, () => request.destroy(new Error('ط§ظ†طھظ‡طھ ظ…ظ‡ظ„ط© ط§ظ„ط§طھطµط§ظ„ ط¨ط¯ظٹط³ظƒظˆط±ط¯')));
        request.on('error', reject);
        if (payload) request.write(payload);
        request.end();
    });
}

function safeLogValue(value, maxLength = 500) {
    return String(value || '').replace(/[\r\n`]/g, ' ').trim().slice(0, maxLength) || 'ط؛ظٹط± ظ…ط¹ط±ظˆظپ';
}

function describeDevice(userAgent) {
    const value = String(userAgent || '');
    let browser = 'ظ…طھطµظپط­ ط؛ظٹط± ظ…ط¹ط±ظˆظپ';

    if (/Edg(?:A|iOS)?\//i.test(value)) browser = 'Microsoft Edge';
    else if (/OPR\/|Opera\//i.test(value)) browser = 'Opera';
    else if (/Firefox\/|FxiOS\//i.test(value)) browser = 'Firefox';
    else if (/SamsungBrowser\//i.test(value)) browser = 'Samsung Internet';
    else if (/Chrome\/|CriOS\//i.test(value)) browser = 'Google Chrome';
    else if (/Safari\//i.test(value)) browser = 'Safari';

    let os = 'ظ†ط¸ط§ظ… ط؛ظٹط± ظ…ط¹ط±ظˆظپ';
    if (/Windows/i.test(value)) os = 'Windows';
    else if (/Android/i.test(value)) os = 'Android';
    else if (/iPhone|iPad|iPod/i.test(value)) os = 'iOS / iPadOS';
    else if (/Macintosh|Mac OS X/i.test(value)) os = 'macOS';
    else if (/Linux/i.test(value)) os = 'Linux';

    let type = 'ط¬ظ‡ط§ط² ط؛ظٹط± ظ…ط¹ط±ظˆظپ';
    if (/iPad|Tablet|PlayBook|Silk/i.test(value)) type = 'ط¬ظ‡ط§ط² ظ„ظˆط­ظٹ';
    else if (/Mobile|iPhone|iPod|Android/i.test(value)) type = 'ظ‡ط§طھظپ';
    else if (/Windows|Macintosh|Mac OS X|Linux/i.test(value)) type = 'ط­ط§ط³ظˆط¨';

    return `ط§ظ„ظ…طھطµظپط­: ${browser} â€¢ ط§ظ„ظ†ط¸ط§ظ…: ${os} â€¢ ط§ظ„ظ†ظˆط¹: ${type}`;
}

function normalizeIp(value) {
    let ip = String(value || '').trim().replace(/^::ffff:/i, '');

    if (ip.startsWith('[')) {
        const end = ip.indexOf(']');
        if (end !== -1) return ip.slice(1, end);
    }

    if (/^\d{1,3}(\.\d{1,3}){3}:\d+$/.test(ip)) return ip.replace(/:\d+$/, '');

    return ip;
}

function isPrivateIp(value) {
    const ip = normalizeIp(value);

    return /^(::1|localhost)$/i.test(ip) ||
        /^10\./.test(ip) ||
        /^127\./.test(ip) ||
        /^169\.254\./.test(ip) ||
        /^192\.168\./.test(ip) ||
        /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
        /^fe80:/i.test(ip) ||
        /^f[cd]/i.test(ip);
}

// ط§ط³طھط®ط±ط§ط¬ ط§ظ„ط¢ظٹط¨ظٹ ط§ظ„ط­ظ‚ظٹظ‚ظٹ ظ„ظ„ط²ط§ط¦ط± ط®ظ„ظپ ط§ظ„ط¨ط±ظˆظƒط³ظٹ (Render / Cloudflare / Pterodactyl)
function clientIp(req) {
    const headers = req.headers || {};
    const candidates = [
        headers['cf-connecting-ip'],
        headers['true-client-ip'],
        headers['x-real-ip'],
        ...String(headers['x-forwarded-for'] || '').split(','),
        req.ip,
        req.socket?.remoteAddress
    ].map(normalizeIp).filter(Boolean);

    const clean = candidates.find(ip => !isPrivateIp(ip)) || candidates[0] || 'ط؛ظٹط± ظ…ط¹ط±ظˆظپ';

    return safeLogValue(clean, 45);
}

function fallbackAvatarSvg() {
    return `
        <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
            <defs>
                <linearGradient id="background" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0" stop-color="#8f1d1d"/>
                    <stop offset="1" stop-color="#2a1010"/>
                </linearGradient>
            </defs>
            <rect width="512" height="512" rx="128" fill="url(#background)"/>
            <path d="M256 84 406 136v112c0 96-61 157-150 190-89-33-150-94-150-190V136L256 84Z" fill="#2b0f0f" stroke="#ff5252" stroke-width="16"/>
            <path d="m256 153 28 56 62 9-45 44 11 62-56-30-56 30 11-62-45-44 62-9 28-56Z" fill="#d63d3d"/>
        </svg>
    `;
}

function fetchDiscordImage(url, redirects = 0) {
    return new Promise((resolve, reject) => {
        let parsed;
        try {
            parsed = new URL(url);
        } catch {
            reject(new Error('Invalid avatar URL'));
            return;
        }

        if (parsed.protocol !== 'https:') {
            reject(new Error('Unsupported avatar protocol'));
            return;
        }

        if (redirects > 3) {
            reject(new Error('Too many avatar redirects'));
            return;
        }

        const request = https.get(parsed, {
            headers: {
                'User-Agent': 'CypherDashboard/1.0',
                Accept: 'image/avif,image/webp,image/png,image/jpeg,image/gif'
            }
        }, response => {
            const status = Number(response.statusCode || 0);
            const location = response.headers.location;

            if (status >= 300 && status < 400 && location) {
                response.resume();
                fetchDiscordImage(new URL(location, parsed).toString(), redirects + 1)
                    .then(resolve, reject);
                return;
            }

            if (status !== 200) {
                response.resume();
                reject(new Error(`Avatar request failed with status ${status}`));
                return;
            }

            const contentLength = Number(response.headers['content-length'] || 0);
            if (contentLength > 5 * 1024 * 1024) {
                response.resume();
                reject(new Error('Avatar is too large'));
                return;
            }

            const chunks = [];
            let size = 0;

            response.on('data', chunk => {
                size += chunk.length;
                if (size <= 5 * 1024 * 1024) {
                    chunks.push(chunk);
                } else {
                    request.destroy(new Error('Avatar is too large'));
                }
            });
            response.on('end', () => {
                if (size > 5 * 1024 * 1024) return;
                resolve({
                    body: Buffer.concat(chunks),
                    contentType: String(response.headers['content-type'] || 'image/png')
                });
            });
            response.on('error', reject);
        });

        request.setTimeout(7000, () => request.destroy(new Error('Avatar request timed out')));
        request.on('error', reject);
    });
}

module.exports = function setupDashboard(app, deps) {
    const {
        client,
        GuildSettings,
        getSettings,
        ensureProtections,
        sendLog,
        jailMember,
        unjailMember,
        isServerAdmin,
        memberHasStaffRole,
        hasStaffAccess,
        DashboardUser,
        DashboardLog,
        STAFF_ROLE_NAME,
        OWNER_ID,
        normalizeText,
        EmbedBuilder,
        ActionRowBuilder,
        ButtonBuilder,
        ButtonStyle,
        ChannelType,
        AttachmentBuilder,
        PermissionsBitField
    } = deps;

    // ظٹطھط­ظ‚ظ‚ ظ…ظ† ط¹ظ‚ظˆط¨ط© "shortcut:<name>": ظٹط±ط¬ظ‘ط¹ ط§ظ„طµظٹط؛ط© ط§ظ„ظ…ظˆط­ظ‘ط¯ط© ظ„ظˆ ط§ظ„ط§ط®طھطµط§ط±
    // ظ…ط­ظپظˆط¸ ظˆط£ظ…ط±ظ‡ ظٹظ‚ط¯ط± ظٹط¹ط§ظ‚ط¨طŒ ظˆط¥ظ„ط§ ظٹط±ط¬ظ‘ط¹ null (ظ…ط§ ظ†ط®ط²ظ‘ظ†ط´ ط¥ط¹ط¯ط§ط¯ط§طھ ظ…ط¹ط·ظˆط¨ط©)
    function resolveShortcutAction(value, settings) {
        if (typeof value !== 'string' || !value.startsWith('shortcut:')) return null;

        const name = value.slice('shortcut:'.length).trim();
        if (!name) return null;

        const saved = (settings?.shortcuts || []).find(
            s => normalizeText(String(s?.name || '')) === normalizeText(name)
        );

        if (!saved?.command) return null;
        if (!PUNISH_SHORTCUT_COMMANDS.includes(saved.command)) return null;

        return `shortcut:${name}`;
    }

    app.set('trust proxy', 1);

    const publicDir = path.join(__dirname, 'public');
    let botAvatarCache = null;

    // ======================================================
    // ط§ظ„ط¬ظ„ط³ط§طھ: express-session (ط§ظ„ط¬ظ„ط³ط© ط§ظ„ط£ط³ط§ط³ظٹط©) + ظƒظˆظƒظٹ ظ…ظˆظ‚ظ‘ط¹ (طھظˆط§ظپظ‚ ظ…ط¹ ط§ظ„ط¬ظ„ط³ط§طھ ط§ظ„ظ‚ط¯ظٹظ…ط©)
    // ======================================================
    app.use(
        session({
            name: SESSION_COOKIE_NAME,
            secret: sessionSecret(),
            resave: false,
            saveUninitialized: false,
            rolling: true,
            cookie: {
                httpOnly: true,
                sameSite: 'lax',
                secure: false,          // ظٹطھظپط¹ظ„ طھظ„ظ‚ط§ط¦ظٹط§ظ‹ ط¹ط¨ط± req.secure ظپظٹ ط§ظ„ظƒظˆظƒظٹ ط§ظ„ظ…ظˆظ‚ظ‘ط¹
                maxAge: SESSION_TTL
            }
        })
    );

    // ======================================================
    // HELPERS
    // ======================================================

    function sendFallbackAvatar(res) {
        res.set({
            'Cache-Control': 'public, max-age=300',
            'Content-Type': 'image/svg+xml; charset=utf-8',
            'X-Content-Type-Options': 'nosniff'
        });
        res.status(200).send(fallbackAvatarSvg());
    }

    function botSnapshot() {
        const guilds = [...client.guilds.cache.values()];
        const user = client.user || null;
        const ready = Boolean(user && (typeof client.isReady === 'function' ? client.isReady() : true));
        const readyTimestamp = Number(client.readyTimestamp || 0);
        const uptime = Number(client.uptime || (readyTimestamp ? Date.now() - readyTimestamp : 0));
        const members = guilds.reduce((total, guild) => total + Number(guild.memberCount || 0), 0);

        return {
            ready,
            status: ready ? 'online' : 'connecting',
            username: user?.username || process.env.BOT_NAME || 'Cypher Security',
            tag: user?.tag || process.env.BOT_NAME || 'Cypher Security',
            avatar: '/api/bot/avatar',
            avatarVersion: user ? `${user.id}:${user.avatar || 'default'}` : null,
            id: user?.id || null,
            uptimeMs: ready ? Math.max(0, uptime) : 0,
            readyAt: readyTimestamp ? new Date(readyTimestamp).toISOString() : null,
            ping: Number.isFinite(client.ws?.ping) ? Math.max(0, Math.round(client.ws.ping)) : null,
            servers: guilds.length,
            members,
            gateway: client.ws?.status || null,
            inviteUrl: user
                ? `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(user.id)}&permissions=8&scope=bot%20applications.commands`
                : null
        };
    }

    function detectPublicOrigin(req) {
        const protoHeader = String(req.headers['x-forwarded-proto'] || '')
            .split(',')
            .map(value => value.trim())
            .find(Boolean);
        const proto = (protoHeader || req.protocol || 'https').split(',')[0].trim();

        let host = String(req.get('host') || '').trim();
        const forwardedHost = String(req.headers['x-forwarded-host'] || '')
            .split(',')
            .map(value => value.trim())
            .find(Boolean);

        if ((!host || /^(localhost|127\.0\.0\.1)(:|$)/i.test(host)) && forwardedHost) {
            host = forwardedHost;
        }

        if (!host) return '';

        return `${proto}://${host}`.replace(/\/+$/, '');
    }

    const CALLBACK_PATHS = ['/api/auth/callback', '/auth/discord/callback'];
    let runtimeCallbackPath = '';

    function callbackPath(req) {
        if (req && /^\/auth\/discord\/callback\/?$/i.test(req.path || '')) {
            runtimeCallbackPath = '/auth/discord/callback';
            return runtimeCallbackPath;
        }
        if (runtimeCallbackPath) return runtimeCallbackPath;

        const configured = envValue('DASHBOARD_REDIRECT_URI');
        if (/\/auth\/discord\/callback\/?$/i.test(configured)) return '/auth/discord/callback';
        return '/api/auth/callback';
    }

    let announcedPublicOrigin = '';

    // ظ†ظƒطھط´ظپ ط§ظ„ط±ط§ط¨ط· ط§ظ„ط¹ط§ظ… ظ…ظ† ط£ظˆظ„ ط·ظ„ط¨ â€” ظ„ط§ط²ظ… ظ‚ط¨ظ„ ط£ظٹ route ط¹ط´ط§ظ† ظٹظ„طھظ‚ط· ظƒظ„ ط´ظٹ
    app.use((req, res, next) => {
        try {
            const detected = detectPublicOrigin(req);

            if (detected) {
                if (typeof deps.setRuntimeDashboardUrl === 'function') {
                    deps.setRuntimeDashboardUrl(detected);
                }

                const isPublic = !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(detected);

                if (isPublic && detected !== announcedPublicOrigin) {
                    announcedPublicOrigin = detected;
                    const callback = oauthRedirectUri(req);

                    console.log('\nًں”— ط±ط§ط¨ط· ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط§ظ„طµط­ظٹط­: ' + detected);

                    for (const ownerId of ownerRecipients()) {
                        Promise.resolve(client.users?.fetch?.(ownerId))
                            .then(owner => owner?.send(
                                'ًں”— **ط±ط§ط¨ط· ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط§ظ„طµط­ظٹط­**\n' + detected +
                                '\n\nط³ط¬ظ‘ظ„ ط±ط§ط¨ط· ط§ظ„ط±ط¬ظˆط¹ ظپظٹ Discord > OAuth2 > Redirects:\n' +
                                callback
                            ))
                            .catch(() => {});
                    }
                }
            }
        } catch (e) {
            console.error('dashboard url detect error:', e.message);
        }

        next();
    });

    app.use('/assets', express.static(publicDir, {
        etag: true,
        lastModified: true,
        maxAge: 0,
        setHeaders: res => {
            // ظ…ط§ ظ†ط¹طھظ…ط¯ ط¹ظ„ظ‰ ط§ظ„ظƒط§ط´ ط£ط¨ط¯ط§ظ‹ â€” app.js ظٹطھط؛ظٹط± ط¨ظƒط«ط±ط© ظˆط§ظ„ط£ط®ط·ط§ط، طھطµط¹ط¨
            res.setHeader('Cache-Control', 'no-store, must-revalidate');
        }
    }));

    // ======================================================
    // HELPERS
    // ======================================================

    async function getUserGuildMember(guild, userId) {
        try {
            let member = guild.members.cache.get(userId);
            if (!member) {
                member = await guild.members.fetch({ user: userId, cache: true, force: false });
            }
            return member || null;
        } catch {
            return null;
        }
    }

    // ط¥ط­طµط§ط¦ظٹط§طھ ط§ظ„ظˆط§ط¬ظ‡ط© ط§ظ„ط±ط¦ظٹط³ظٹط©:
    // ظƒظ… ط³ظٹط±ظپط± ط¯ط§ط®ظ„ظ‡ ط§ظ„ظ…ط³طھط®ط¯ظ…طŒ ظƒظ… ط¹ط¶ظˆ ظپظٹ ظƒظ„ ط§ظ„ط³ظٹط±ظپط±ط§طھطŒ ظˆظƒظ… ظˆط§ط­ط¯ ط£ظˆظ†ظ„ط§ظٹظ†
    // ظ…ظ„ط§ط­ط¸ط©: ط§ظ„ط¨ظˆطھ ظ…ط§ ط¹ظ„ظٹظ‡ intent PresenceطŒ ظپط§ظ„ط¹ط¯ط¯ ط§ظ„ط£ظˆظ†ظ„ط§ظٹظ† ظٹط¬ظٹط¨ ظ…ظ†
    // ط£ط±ظ‚ط§ظ… ط¯ظٹط³ظƒظˆط±ط¯ ط§ظ„طھظ‚ط±ظٹط¨ظٹط© ظپظٹ /users/@me/guilds
    function dashboardStats(sessionGuilds = [], liveGuilds = []) {
        const all = [...client.guilds.cache.values()];

        // 1) ط§ظ„ط£ط¹ط¶ط§ط، ظ…ظ† ظƒط§ط´ ط§ظ„ط¨ظˆطھ (ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ„ظٹ ط§ظ„ط¨ظˆطھ ط¯ط§ط®ظ„ظ‡ط§)
        let botMembers = 0;
        for (const g of all) botMembers += Number(g.memberCount || 0);

        // 2) ظ…ظ† ظ‚ط§ط¦ظ…ط© OAuth (ظƒظ„ ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…)
        const members = sessionGuilds.reduce((sum, g) => sum + Number(g.approximate_member_count || 0), 0);
        const online = sessionGuilds.reduce((sum, g) => sum + Number(g.approximate_presence_count || 0), 0);
        const hasCounts = sessionGuilds.some(g => Number.isFinite(g.approximate_member_count));

        // 3) ط§ط­طھظٹط§ط·ظٹ: ظ„ظˆ ط¯ظٹط³ظƒظˆط±ط¯ ظ…ط§ ط£ط±ط³ظ„ ط§ظ„ط£ط¹ط¯ط§ط¯ ط§ظ„طھظ‚ط±ظٹط¨ظٹط© ظ†ط³طھط®ط¯ظ… ظƒط§ط´ ط§ظ„ط¨ظˆطھ
        const fallbackMembers = liveGuilds.reduce((sum, g) => sum + Number(g.memberCount || 0), 0);
        let onlineMembers = 0;
        for (const g of all) {
            for (const m of g.members.cache.values()) {
                if (m.user?.bot) continue;
                if (m.presence?.status && m.presence.status !== 'offline') onlineMembers++;
            }
        }

        return {
            guilds: sessionGuilds.length,
            members: hasCounts ? members : fallbackMembers,
            online: hasCounts ? online : onlineMembers,
            adminGuilds: sessionGuilds.length,
            managedGuilds: liveGuilds.length,
            botGuilds: all.length,
            botMembers,
            countsFromDiscord: hasCounts
        };
    }

    // ظ‡ظ„ طµط§ط­ط¨ ط§ظ„ط­ط³ط§ط¨ ظ…ظپط¹ظ‘ظ„ ط¨ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯طں (ظ„ظˆ ط§ظ„ظ…ط§ظ„ظƒ ط£ظ„ط؛ط§ظ‡ ط¨ظ€ /dashboard revoke)
    async function isDashboardRevoked(userId) {
        const key = String(userId);
        const cached = accessCache.get(key);
        if (cached && Date.now() - cached.at < ACCESS_CACHE_TTL) return cached.revoked;

        const row = await DashboardUser.findOne({ userId: key })
            .select('authorized')
            .lean()
            .catch(() => null);

        const revoked = row?.authorized === false;
        accessCache.set(key, { revoked, at: Date.now() });

        return revoked;
    }

    // ظ‡ظ„ ط§ظ„ظ…ط³طھط®ط¯ظ… ظٹظ‚ط¯ط± ظٹط´ظˆظپ/ظٹط¯ظٹط± ظ‡ط°ط§ ط§ظ„ط³ظٹط±ظپط±طں
    function isAboveBotRole(member, guild) {
        const botHighest = guild?.members?.me?.roles?.highest;
        if (!botHighest) return false;
        const pos = member?.roles?.highest?.position ?? -1;
        return pos > botHighest.position;
    }

    // Dashboard access: owner OR member with a role above the bot's highest role.
    async function canManage(userId, guild) {
        if (await isDashboardRevoked(userId)) return false;
        if (isBotOwner(userId)) return true;

        const member = await getUserGuildMember(guild, userId);
        if (!member) return false;

        return isAboveBotRole(member, guild);
    }
    function isWhitelistManager(userId, guild) {
        if (!userId) return false;
        if (ownerRecipients().includes(String(userId))) return true;
        return Boolean(guild?.ownerId) && String(guild.ownerId) === String(userId);
    }

    // ط¬ظ„ط¨ ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط¬ظˆظ‘ط²ط© ظ„ظ„ظ…ط³طھط®ط¯ظ…طŒ ظˆط­ظپط¸ظ‡ط§ ظپظٹ ظ‚ط§ط¹ط¯ط© ط§ظ„ط¨ظٹط§ظ†ط§طھ (ظƒط§ط´ ط¯ط§ط¦ظ…)
    async function fetchAccessibleServers(userId) {
        const guilds = [];
        for (const guild of client.guilds.cache.values()) {
            const ok = await canManage(userId, guild);
            if (!ok) continue;

            guilds.push({
                id: guild.id,
                name: guild.name,
                icon: guild.iconURL({ size: 256 }),
                banner: guild.bannerURL({ size: 256 }),
                memberCount: guild.memberCount,
                ownerId: guild.ownerId,
                verified: guild.verified,
                boostTier: guild.premiumTier,
                boostCount: guild.premiumSubscriptionCount,
                createdAt: guild.createdTimestamp
            });
        }

        serversCache.set(userId, { guilds, cachedAt: Date.now() });

        try {
            await DashboardUser.updateOne(
                { userId },
                { $set: { guilds, updatedAt: new Date() } },
                { upsert: true }
            );
        } catch (error) {
            if (error?.code === 11000) {
                await DashboardUser.updateOne(
                    { userId },
                    { $set: { guilds, updatedAt: new Date() } }
                ).catch(() => {});
            }
        }

        return guilds;
    }

    // طھط­ط¯ظٹط« ظپظٹ ط§ظ„ط®ظ„ظپظٹط© ط­طھظ‰ ظ„ط§ ظٹظ†طھط¸ط± ط§ظ„ظ…ط³طھط®ط¯ظ… ط¹ظ†ط¯ظ…ط§ ظٹظƒظˆظ† ط§ظ„ظƒط§ط´ ط¬ط§ظ‡ط²ط§ظ‹
    async function refreshServersInBackground(userId) {
        try {
            await fetchAccessibleServers(userId);
        } catch {}
    }

    // ظ„ط§ط¦ط­ط© ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³ظ…ظˆط­ ظ„ظ„ظ…ط³طھط®ط¯ظ… ط¥ط¯ط§ط±طھظ‡ط§:
    // 1) ط¥ط°ط§ ظƒط§ظ† ط¨ط§ظ„ط°ط§ظƒط±ط© (30 ط¯ظ‚ظٹظ‚ط©) -> ظپظˆط±ط§ظ‹
    // 2) ط¥ظ„ط§ ط¥ط°ط§ ظ„ظڈظپظٹطھ ظ„ظ‡ ظ…ظ† ظ‚ط¨ظ„ (ظ‚ط§ط¹ط¯ط© ط§ظ„ط¨ظٹط§ظ†ط§طھ) -> ظپظˆط±ط§ظ‹ + طھط­ط¯ظٹط« ط¨ط§ظ„ط®ظ„ظپظٹط©
    // 3) ط؛ظٹط± ط°ظ„ظƒ -> ظٹط¬ظ„ط¨ ظˆظٹظپط­طµ ظˆظٹط­ظپط¸ ط£ظˆظ„ ظ…ط±ط©
    async function filterCachedServers(userId, entries) {
        const allowed = [];
        for (const entry of entries) {
            const guild = client.guilds.cache.get(entry.id);
            if (guild && await canManage(userId, guild)) allowed.push(entry);
        }
        return allowed;
    }

    async function accessibleServers(userId, forceRefresh = false) {
        const cached = serversCache.get(userId);
        if (!forceRefresh && cached && cached.guilds.length && Date.now() - cached.cachedAt < SERVERS_CACHE_TTL) {
            const guilds = await filterCachedServers(userId, cached.guilds);
            if (guilds.length !== cached.guilds.length) {
                serversCache.set(userId, { guilds, cachedAt: Date.now() });
            }
            return guilds;
        }

        return fetchAccessibleServers(userId);
    }

    // ظ…ط§ظ„ظƒ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯: OWNER_IDS (ظ…ظپطµظˆظ„ط© ط¨ظپط§طµظ„ط©) ط£ظˆ OWNER_ID
    function ownerRecipients() {
        const list = String(process.env.OWNER_IDS || OWNER_ID)
            .split(',')
            .map(id => id.trim())
            .filter(id => /^\d{15,21}$/.test(id));

        return [...new Set(list.length ? list : [OWNER_ID])];
    }

    // ًں”’ ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ (ظ‡ظˆ ط§ظ„ظٹ ط±طھظ‘ط¨ ط§ظ„ط¨ظˆطھ): ظ„ظ‡ ظˆط­ط¯ظ‡ ط¥ط¹ط¯ط§ط¯ط§طھ ط§ظ„ط­ظ…ط§ظٹط©
    // ط£ظٹ ط¥ط¯ظ…ظ† ط«ط§ظ†ظٹ ظٹط¯ط®ظ„ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ظˆظٹط´ظˆظپطŒ ط¨ط³ ظ…ط§ ظٹظ„ظ…ط³ ط¥ط¹ط¯ط§ط¯ط§طھ ط§ظ„ط­ظ…ط§ظٹط©.
    function isBotOwner(userId) {
        if (!userId) return false;
        return ownerRecipients().includes(String(userId));
    }

    // ======================================================
    // ظ‚ط§ط¦ظ…ط© ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ظˆط­ظ‘ط¯ط© ظ„ظ„ظ…ط³طھط®ط¯ظ…
    // 1) ط³ظٹط±ظپط±ط§طھ ط§ظ„ط¨ظˆطھ ط§ظ„ظ„ظٹ ط§ظ„ظ…ط³طھط®ط¯ظ… ظٹظ‚ط¯ط± ظٹط¯ظٹط±ظ‡ط§ (botInside = true)
    // 2) ط³ظٹط±ظپط±ط§طھظ‡ ط§ظ„ظ„ظٹ ط¹ظ†ط¯ظ‡ ظپظٹظ‡ط§ Administrator ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯ ظˆط§ظ„ط¨ظˆطھ ظ…ظˆ ط¯ط§ط®ظ„ظ‡ط§
    //    (botInside = false) â€” ط¹ط´ط§ظ† ظٹط¹ط±ظپ ظˆظٹظ† ظٹط¶ظٹظپ ط§ظ„ط¨ظˆطھ
    // ======================================================
    function botInside(guildId) {
        return client.guilds.cache.has(String(guildId));
    }

    function liveGuildRow(guild) {
        // ظٹط¬ظٹظ†ط§ ط¨ط£ظٹ ط´ظƒظ„: ظƒط§ط¦ظ† Guild ظ…ظ† ظƒط§ط´ ط§ظ„ط¨ظˆطھطŒ ط£ظˆ طµظپ ط¬ط§ظ‡ط² ظ…ظ† ظƒط§ط´ ط§ظ„ط³ظٹط±ظپط±ط§طھ
        const icon = typeof guild.iconURL === 'function' ? guild.iconURL({ size: 256 }) : (guild.icon ?? null);
        const banner = typeof guild.bannerURL === 'function' ? guild.bannerURL({ size: 256 }) : (guild.banner ?? null);

        return {
            id: String(guild.id),
            name: guild.name || 'ط³ظٹط±ظپط±',
            icon,
            banner,
            memberCount: guild.memberCount ?? null,
            onlineCount: guild.onlineCount ?? null,
            ownerId: guild.ownerId ?? null,
            verified: guild.verified ?? false,
            boostTier: guild.premiumTier ?? guild.boostTier ?? 0,
            boostCount: guild.premiumSubscriptionCount ?? guild.boostCount ?? 0,
            createdAt: guild.createdTimestamp ?? guild.createdAt ?? null,
            admin: true,
            botInside: true,
            notInBot: false
        };
    }

    function externalGuildRow(guild) {
        // ط§ظ„ط¨ظˆطھ ظ…ظ…ظƒظ† ظٹظƒظˆظ† ط¯ط§ط®ظ„ ط§ظ„ط³ظٹط±ظپط± ط¨ط³ ط§ظ„ظ…ط³طھط®ط¯ظ… ظ…ط§ ظ‚ط¯ط± ظ†ظ‚ط±ط£ ط¹ط¶ظˆظٹطھظ‡ â€”
        // ظ†ط±ط¬ط¹ ظ„ظ„ظˆط§ظ‚ط¹ ط¨ط¯ظ„ ظ…ط§ ظ†ظپطھط±ط¶ ط¥ظ†ظ‡ ظ…ظˆ ط¯ط§ط®ظ„
        const inside = botInside(guild.id);

        return {
            id: String(guild.id),
            name: guild.name || 'ط³ظٹط±ظپط±',
            icon: guild.icon || null,
            banner: null,
            memberCount: Number.isFinite(guild.approximate_member_count) ? guild.approximate_member_count : null,
            onlineCount: Number.isFinite(guild.approximate_presence_count) ? guild.approximate_presence_count : null,
            ownerId: null,
            verified: false,
            boostTier: 0,
            boostCount: 0,
            createdAt: null,
            admin: guild.hasAdministrator === true || guild.owner === true,
            botInside: inside,
            notInBot: !inside
        };
    }

    function mergeUserServers(liveGuilds = [], oauthGuilds = []) {
        const seen = new Set();
        const merged = [];

        for (const guild of liveGuilds) {
            const id = String(guild?.id || '');
            if (!id || seen.has(id)) continue;
            seen.add(id);
            merged.push(liveGuildRow(guild));
        }

        for (const guild of oauthGuilds) {
            const id = String(guild?.id || '');
            if (!id || seen.has(id)) continue;
            seen.add(id);
            merged.push(externalGuildRow(guild));
        }

        return merged;
    }

    // ======================================================
    // ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ… ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯ (طھظڈط­ط¯ظژظ‘ط« ظƒظ„ 30 ط¯ظ‚ظٹظ‚ط©)
    // ظ„ظˆ ط§ظ„طھظˆظƒظ† ط§ظ†طھظ‡ظ‰ ظ†ط¬ط¯ط¯ظ‡ ظ…ظ† ط§ظ„ظ€ refresh_token ط§ظ„ظ…ط­ظپظˆط¸ ط¨ط§ظ„ط¬ظ„ط³ط©طŒ
    // ظˆط¥ظ„ط§ ظ…ط§ ظ†ظپظ‚ط¯ ظ‚ط§ط¦ظ…ط© ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ„ظٹ ط§ظ„ط¨ظˆطھ ظ…ظˆ ط¯ط§ط®ظ„ظ‡ط§.
    // ======================================================
    async function fetchOAuthGuilds(accessToken) {
        if (!accessToken) return null;

        try {
            const raw = await discordRequest(`${DISCORD_API}/users/@me/guilds`, {
                headers: { Authorization: `Bearer ${accessToken}` }
            });
            return filterAdminGuilds(raw);
        } catch {
            return null;
        }
    }

    async function sessionOAuthGuilds(req, force = false) {
        const data = req?.session?.user;
        if (!data) return [];

        const fresh = data.guildsFetchedAt && Date.now() - data.guildsFetchedAt < OAUTH_GUILDS_TTL;
        if (!force && fresh) return data.guilds || [];

        const direct = await fetchOAuthGuilds(data.accessToken);
        if (direct) {
            data.guilds = direct;
            data.guildsFetchedAt = Date.now();
            return direct;
        }

        if (!data.refreshToken) return data.guilds || [];

        try {
            const refreshed = await discordRequest(`${DISCORD_API}/oauth2/token`, {
                method: 'POST',
                form: true,
                body: {
                    client_id: oauthClientId(),
                    client_secret: oauthClientSecret(),
                    grant_type: 'refresh_token',
                    refresh_token: data.refreshToken
                }
            });

            if (!refreshed?.access_token) return data.guilds || [];

            data.accessToken = refreshed.access_token;
            if (refreshed.refresh_token) data.refreshToken = refreshed.refresh_token;

            const guilds = await fetchOAuthGuilds(data.accessToken);
            if (guilds) {
                data.guilds = guilds;
                data.guildsFetchedAt = Date.now();
                return guilds;
            }
        } catch {}

        return data.guilds || [];
    }

    // ط¥ط¨ظ„ط§ط؛ ط§ظ„ظ…ط§ظ„ظƒ (ط£ظˆ ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ) ط¨ط£ظٹ ط¯ط®ظˆظ„ ظ„ظ„ط¯ط§ط´ط¨ظˆط±ط¯: ط§ظ„ظٹظˆط²ط± + ط§ظ„ط¢ظٹط¯ظٹ + ط§ظ„ط¢ظٹط¨ظٹ ط§ظ„ط­ظ‚ظٹظ‚ظٹ + ط§ظ„ط¬ظ‡ط§ط²
    async function notifyDashboardLogin(req, userId, user) {
        const loggedAt = new Date();
        const loginDevice = safeLogValue(describeDevice(req.get('user-agent')), 500);
        const ip = clientIp(req);

        // ط¯ظٹط³ظƒظˆط±ط¯ ظٹط±ط¬ظ‘ط¹ global_name ظˆ username ط¨ط¯ظˆظ† طھط§ظ‚
        const displayName = user?.global_name && user.global_name !== user.username
            ? `${user.username} (${user.global_name})`
            : (user?.username || user?.tag || userId);
        const username = safeLogValue(displayName, 100);

        // 1) طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ظپظٹ ظ‚ط§ط¹ط¯ط© ط§ظ„ط¨ظٹط§ظ†ط§طھ (ط§ظ„ط¹ط¯ط¯ + ط§ظ„ط¬ظ‡ط§ط²)

        const previous = await DashboardUser.findOne({ userId: String(userId) })
            .select('loginCount firstLoginAt')
            .lean()
            .catch(() => null);

        const loginCount = (Number(previous?.loginCount) || 0) + 1;
        const isFirstLogin = !previous?.firstLoginAt;

        await DashboardUser.updateOne(
            { userId: String(userId) },
            {
                $set: {
                    username,
                    lastLoginAt: loggedAt,
                    lastLoginIp: ip,
                    lastLoginDevice: loginDevice,
                    loginCount,
                    updatedAt: loggedAt
                },
                $setOnInsert: {
                    firstLoginAt: loggedAt,
                    firstLoginIp: ip,
                    firstLoginDevice: loginDevice
                }
            },
            { upsert: true }
        ).catch(() => {});

        // 2) ط±ط³ط§ظ„ط© ط®ط§طµط© ظ„ظƒظ„ ظ…ط§ظ„ظƒ / ط±ط§ط¹ظچ
        const embed = new EmbedBuilder()
            .setColor(isFirstLogin ? 0x57F287 : 0x5865F2)
            .setTitle(isFirstLogin ? 'ًں†• ط£ظˆظ„ ط¯ط®ظˆظ„ ظ„ظ„ط¯ط§ط´ط¨ظˆط±ط¯' : 'ًں”گ طھط³ط¬ظٹظ„ ط¯ط®ظˆظ„ ظ„ظ„ط¯ط§ط´ط¨ظˆط±ط¯')
            .setDescription(
                isFirstLogin
                    ? 'âœ… ط­ط³ط§ط¨ ط¬ط¯ظٹط¯ ط¯ط®ظ„ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ظ„ط£ظˆظ„ ظ…ط±ط©.'
                    : 'âœ… طھظ… طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ط¨ظ†ط¬ط§ط­ ط¹ط¨ط± ط­ط³ط§ط¨ Discord.'
            )
            .addFields(
                {
                    name: 'ًں‘¤ ط§ظ„ظٹظˆط²ط±',
                    value: `<@${userId}>\n\`${username}\``,
                    inline: true
                },
                {
                    name: 'ًں†” ط§ظ„ط¢ظٹط¯ظٹ',
                    value: `\`${userId}\``,
                    inline: true
                },
                {
                    name: 'ًںŒگ ط§ظ„ط¢ظٹط¨ظٹ ط§ظ„ط­ظ‚ظٹظ‚ظٹ',
                    value: `\`${ip}\``,
                    inline: true
                },
                {
                    name: 'ًں“± ط§ظ„ط¬ظ‡ط§ط² / ط§ظ„ظ…طھطµظپط­',
                    value: loginDevice,
                    inline: false
                },
                {
                    name: 'ًں”¢ ط¹ط¯ط¯ ظ…ط±ط§طھ ط§ظ„ط¯ط®ظˆظ„',
                    value: `\`${loginCount}\`${previous?.firstLoginAt ? `\nط£ظˆظ„ ط¯ط®ظˆظ„: <t:${Math.floor(new Date(previous.firstLoginAt).getTime() / 1000)}:f>` : ''}`,
                    inline: true
                },
                {
                    name: 'ًں•’ ظˆظ‚طھ ط§ظ„ط¯ط®ظˆظ„',
                    value: `<t:${Math.floor(loggedAt.getTime() / 1000)}:F>\n\`${loggedAt.toISOString()}\``,
                    inline: true
                }
            )
            .setTimestamp(loggedAt);

        for (const ownerId of ownerRecipients()) {
            try {
                const owner = await client.users.fetch(ownerId);
                if (!owner) continue;
                await owner.send({ embeds: [embed] });
            } catch (error) {
                console.warn(`[DASHBOARD] ظ…ط§ ظ‚ط¯ط±طھ ط£ط±ط³ظ„ طھظ†ط¨ظٹظ‡ ط§ظ„ط¯ط®ظˆظ„ ظ„ظ€ ${ownerId}: ${error.message}`);
            }
        }
    }

    // ط¥ط¨ظ„ط§ط؛ ط§ظ„ظ…ط§ظ„ظƒ (ط£ظˆ ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ) ط¨ط£ظٹ ظ…ط­ط§ظˆظ„ط© ط¯ط®ظˆظ„ ظپط§ط´ظ„ط© ط£ظˆ ط؛ظٹط± ظ…طµط±ظ‘ط­ ط¨ظ‡ط§
    async function notifyFailedLogin(req, reason, userId = 'ط؛ظٹط± ظ…ط¹ط±ظˆظپ') {
        const attemptAt = new Date();

        const embed = new EmbedBuilder()
            .setColor(0xED4245)
            .setTitle('âڑ ï¸ڈ ظ…ط­ط§ظˆظ„ط© ط¯ط®ظˆظ„ ظ„ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ظپط§ط´ظ„ط©')
            .setDescription(`â‌Œ ${safeLogValue(reason, 300)}`)
            .addFields(
                {
                    name: 'ًں†” ط§ظ„ط¢ظٹط¯ظٹ',
                    value: `\`${safeLogValue(userId, 40)}\``,
                    inline: true
                },
                {
                    name: 'ًںŒگ ط§ظ„ط¢ظٹط¨ظٹ',
                    value: `\`${clientIp(req)}\``,
                    inline: true
                },
                {
                    name: 'ًں§­ ط¹ظ†ظˆط§ظ† ط§ظ„ط·ظ„ط¨ ط§ظ„ط£طµظ„ظٹ',
                    value: `\`${safeLogValue(req.headers['x-forwarded-for'] || req.socket?.remoteAddress, 90)}\``,
                    inline: false
                },
                {
                    name: 'ًں“± ط§ظ„ط¬ظ‡ط§ط²',
                    value: safeLogValue(describeDevice(req.get('user-agent')), 500),
                    inline: false
                },
                {
                    name: 'ًں•’ ظˆظ‚طھ ط§ظ„ظ…ط­ط§ظˆظ„ط©',
                    value: `<t:${Math.floor(attemptAt.getTime() / 1000)}:F>\n\`${attemptAt.toISOString()}\``,
                    inline: true
                }
            )
            .setTimestamp(attemptAt);

        for (const ownerId of ownerRecipients()) {
            try {
                const owner = await client.users.fetch(ownerId);
                if (!owner) continue;
                await owner.send({ embeds: [embed] });
            } catch {}
        }
    }

    // طھط³ط¬ظٹظ„ ط£ظٹ طھط¹ط¯ظٹظ„ ظپظٹ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ (ط³ط¬ظ„ ط§ظ„طھط¯ظ‚ظٹظ‚)
    async function logDashboard(guildId, userId, action, details) {
        try {
            const user = await client.users.fetch(userId).catch(() => null);
            await DashboardLog.create({
                guildId,
                userId,
                username: user ? user.tag : String(userId),
                action,
                details
            });
        } catch {}
    }

    function requireUser(req, res) {
        const s = hasSession(req);
        if (!s) {
            res.status(401).json({ ok: false, error: 'ظٹط±ط¬ظ‰ طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ط£ظˆظ„ط§ظ‹.' });
            return null;
        }
        return s;
    }

    async function requireGuild(req, res, userId) {
        const s = requireUser(req, res);
        if (!s) return null;

        const guild = client.guilds.cache.get(req.params.guildId);
        if (!guild) {
            res.status(404).json({ ok: false, error: 'ط§ظ„ط³ظٹط±ظپط± ط؛ظٹط± ظ…ظˆط¬ظˆط¯.' });
            return null;
        }

        const ok = await canManage(userId, guild);
        if (!ok) {
            res.status(403).json({ ok: false, error: 'ظ„ط§ طھظ…ظ„ظƒ طµظ„ط§ط­ظٹط© ط¥ط¯ط§ط±ط© ظ‡ط°ط§ ط§ظ„ط³ظٹط±ظپط±.' });
            return null;
        }

        return { s, guild };
    }

    function jsonSettings(settings) {
        return JSON.parse(JSON.stringify(settings.toObject ? settings.toObject() : settings));
    }

    // ======================================================
    // ط§ظ„طµظپط­ط© ط§ظ„ط±ط¦ظٹط³ظٹط© + ظ…ط¹ظ„ظˆظ…ط§طھ ط§ظ„ط¨ظˆطھ ط§ظ„ط¹ط§ظ…ط©
    // ======================================================

    app.get('/', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache');
        res.sendFile(path.join(publicDir, 'index.html'));
    });

    app.get('/api/bot/avatar', async (req, res) => {
        const user = client.user;
        if (!user) return sendFallbackAvatar(res);

        const cacheKey = `${user.id}:${user.avatar || 'default'}`;
        if (botAvatarCache && botAvatarCache.key === cacheKey && botAvatarCache.expiresAt > Date.now()) {
            res.set({
                'Cache-Control': 'public, max-age=3600',
                'Content-Type': botAvatarCache.contentType,
                'X-Content-Type-Options': 'nosniff'
            });
            return res.status(200).send(botAvatarCache.body);
        }

        try {
            const avatarUrl = user.displayAvatarURL({ size: 512 });
            const image = await fetchDiscordImage(avatarUrl);
            botAvatarCache = {
                key: cacheKey,
                body: image.body,
                contentType: image.contentType,
                expiresAt: Date.now() + 60 * 60 * 1000
            };
            res.set({
                'Cache-Control': 'public, max-age=3600',
                'Content-Type': image.contentType,
                'X-Content-Type-Options': 'nosniff'
            });
            res.status(200).send(image.body);
        } catch {
            sendFallbackAvatar(res);
        }
    });

    app.get('/api/bot', (req, res) => {
        res.set('Cache-Control', 'no-store');
        res.json({ ok: true, bot: botSnapshot(), now: Date.now() });
    });

    // ======================================================
    // ط§ظ„ط¯ط®ظˆظ„: طھط³ط¬ظٹظ„ ط¯ط®ظˆظ„ ط¨ط­ط³ط§ط¨ Discord ظ…ط¨ط§ط´ط±ط© (ط¨ط¯ظˆظ† ط¢ظٹط¯ظٹ ظˆظ„ط§ ظƒظˆط¯)
    // ======================================================

    // ======================================================
    // ط§ظ„ط¯ط®ظˆظ„: طھط³ط¬ظٹظ„ ط¯ط®ظˆظ„ ط¨ط­ط³ط§ط¨ Discord ظ…ط¨ط§ط´ط±ط© (ط¨ط¯ظˆظ† ط¢ظٹط¯ظٹ ظˆظ„ط§ ظƒظˆط¯)
    // ======================================================

    // ======================================================
    // ط¥ط¹ط¯ط§ط¯ط§طھ OAuth â€” ظ†ط¨ط­ط« ظپظٹ ظƒظ„ ط§ظ„ط£ط³ظ…ط§ط، ط§ظ„ظ…طھظˆظ‚ط¹ط© + ظ…ظ„ظپ .env
    // ======================================================

    function oauthClientId() {
        const configured = envValue(
            'DASHBOARD_CLIENT_ID',
            'CLIENT_ID',
            'DISCORD_CLIENT_ID',
            'OAUTH_CLIENT_ID'
        );
        if (isSnowflake(configured)) return configured;

        // âœ… ط¢ظٹط¯ظٹ طھط·ط¨ظٹظ‚ OAuth = ط¢ظٹط¯ظٹ ط§ظ„ط¨ظˆطھ ظ†ظپط³ظ‡.
        // ظپظ„ظˆ CLIENT_ID ظ…ظˆ ظ…ظˆط¬ظˆط¯ ط¨ط§ظ„ط§ط³طھط¶ط§ظپط© ظ†ظƒظ…ظ‘ظ„ ط¨ط¯ظˆظ† ظ…ط§ ظ†ظˆظ‚ظپ طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„.
        const botId = String(client?.user?.id || '');
        if (isSnowflake(botId)) return botId;

        return '';
    }

    // ظ…ظ† ظˆظٹظ† ط¬ط§ ط§ظ„ظ€ client idطں (ظ„ظ„طھط´ط®ظٹطµ ظپظ‚ط·)
    function oauthClientIdSource() {
        const fromProcess = [
            'DASHBOARD_CLIENT_ID', 'CLIENT_ID', 'DISCORD_CLIENT_ID', 'OAUTH_CLIENT_ID'
        ].some(key => isSnowflake(process.env[key]));

        if (fromProcess) return 'env';
        if (isSnowflake(envFileValues().DASHBOARD_CLIENT_ID || envFileValues().CLIENT_ID)) return '.env';
        if (isSnowflake(client?.user?.id)) return 'bot';
        return 'none';
    }

    function oauthClientSecret() {
        return envValue(
            'DASHBOARD_CLIENT_SECRET',
            'CLIENT_SECRET',
            'DISCORD_CLIENT_SECRET',
            'OAUTH_CLIENT_SECRET',
            'DASHBOARD_SECRET'
        );
    }

    let announcedCallback = '';

    function oauthRedirectUri(req) {
        const configured = envValue('DASHBOARD_REDIRECT_URI');
        const origin = detectPublicOrigin(req) || `${req.protocol}://${req.get('host')}`;
        const detected = `${origin}${callbackPath(req)}`;

        // ط±ط§ط¨ط· ظ…ظƒطھظˆط¨ ط¹ظ„ظ‰ localhost ظ…ط§ ظٹظ†ظپط¹ ط¹ظ„ظ‰ ط§ط³طھط¶ط§ظپط© ط¹ط§ظ…ط© â€” ظ†طھط¬ط§ظ‡ظ„ظ‡ ظˆظ†ظƒطھط´ظپظ‡ ظ…ظ† ط§ظ„ط·ظ„ط¨
        const finalUri = configured && !/localhost|127\.0\.0\.1/i.test(configured) ? configured : detected;

        // ط£ظˆظ„ ظ…ط±ط© ظ†ط¹ط±ظپ ط±ط§ط¨ط·ظ†ط§ ط§ظ„ط¹ط§ظ… = ظ†ط·ط¨ط¹ظ‡ ظپظٹ ط§ظ„ظ„ظˆظ‚ ط¹ط´ط§ظ† ظٹظ†ط³ط®ظ‡ طµط§ط­ط¨ ط§ظ„ط¨ظˆطھ ظˆظٹط³ط¬ظ‘ظ„ظ‡ ظپظٹ ط¯ظٹط³ظƒظˆط±ط¯
        if (finalUri !== announcedCallback) {
            announcedCallback = finalUri;
            console.log('ًں”— ط³ط¬ظ‘ظ„ ظ‡ط°ط§ ط§ظ„ط±ط§ط¨ط· ظپظٹ Discord > OAuth2 > Redirects:');
            console.log('   ' + finalUri);
            console.log('   ظˆط±ط§ط¨ط· ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط§ظ„ظ„ظٹ ظٹظپطھط­ظ‡ ط§ظ„ظ…ط³طھط®ط¯ظ…: ' + finalUri.replace(/\/(api\/auth|auth\/discord)\/callback$/, ''));
        }

        return finalUri;
    }

    function oauthReady() {
        return Boolean(oauthClientId() && oauthClientSecret());
    }

    // ظˆط´ ط§ظ„ظ†ط§ظ‚طµ ط¨ط§ظ„ط¶ط¨ط·طں (ط§ظ„ظˆط§ط¬ظ‡ط© طھط¹ط±ط¶ظ‡ ظ„ظ„ظ…ط³طھط®ط¯ظ… ط¨ط¯ظ„ ط±ط³ط§ظ„ط© ط¹ط§ظ…ط©)
    function oauthMissing() {
        const missing = [];
        if (!oauthClientId()) missing.push('CLIENT_ID');
        if (!oauthClientSecret()) missing.push('CLIENT_SECRET');
        return missing;
    }

    function oauthHint() {
        const missing = oauthMissing();
        if (!missing.length) return '';

        if (missing.includes('CLIENT_SECRET')) {
            return 'ظ†ط§ظ‚طµ ط§ظ„ظ…طھط؛ظٹظ‘ط± CLIENT_SECRET â€” ط§ظ†ط³ط®ظ‡ ظ…ظ† Discord Developer Portal > OAuth2 > General > Client SecretطŒ '
                + 'ظˆط­ط·ظ‡ ظپظٹ ظ…طھط؛ظٹظ‘ط±ط§طھ ط§ظ„ط§ط³طھط¶ط§ظپط© (ط£ظˆ ظ…ظ„ظپ .env) ظ…ط¹ CLIENT_IDطŒ ط«ظ… ط£ط¹ط¯ طھط´ط؛ظٹظ„ ط§ظ„ط¨ظˆطھ.';
        }

        return 'ظ†ط§ظ‚طµ ط§ظ„ظ…طھط؛ظٹظ‘ط± CLIENT_ID (ظˆظ‡ظˆ ط¢ظٹط¯ظٹ ط§ظ„طھط·ط¨ظٹظ‚ ظ…ظ† Discord Developer Portal > OAuth2 > General)طŒ '
            + 'ط£ظˆ طھط£ظƒط¯ ط£ظ† ط§ظ„ط¨ظˆطھ ظ‚ط¯ط± ظٹط³ط¬ظ‘ظ„ ط¯ط®ظˆظ„ ط¨ط¯ظٹط³ظƒظˆط±ط¯طŒ ط«ظ… ط£ط¹ط¯ طھط´ط؛ظٹظ„ظ‡.';
    }

    function sessionCookie(req, token, maxAgeSeconds) {
        const secure = req.secure || String(req.headers['x-forwarded-proto'] || '').includes('https');
        return `dash_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAgeSeconds}${secure ? '; Secure' : ''}`;
    }

    function authErrorRedirect(res, message) {
        res.redirect('/#login-error=' + encodeURIComponent(message));
    }

    // ط§ظ„ط®ط·ظˆط© 1: طھظˆط¬ظٹظ‡ ط§ظ„ظ…ط³طھط®ط¯ظ… ظ„طµظپط­ط© طھط³ط¬ظٹظ„ ط¯ط®ظˆظ„ ط¯ظٹط³ظƒظˆط±ط¯
    // silent=1 â†’ ظ…ط­ط§ظˆظ„ط© ط¯ط®ظˆظ„ طµط§ظ…طھط© (ظپظˆط±ظٹط© ط¥ظ† ظƒط§ظ† ظ…ط³ط¬ظ„ ط¨ط¯ظٹط³ظƒظˆط±ط¯طŒ ط¨ط¯ظˆظ† ط£ظٹ ط¶ط؛ط·ط§طھ)
    app.get('/api/auth/login', (req, res) => {
        if (!oauthReady()) {
            return authErrorRedirect(
                res,
                oauthHint() || 'طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ط؛ظٹط± ظ…ظڈظپط¹ظ‘ظ„: ط£ط¶ظپ CLIENT_ID ظˆ CLIENT_SECRET ط«ظ… ط£ط¹ط¯ طھط´ط؛ظٹظ„ ط§ظ„ط¨ظˆطھ.'
            );
        }

        const silent = req.query.silent === '1';
        const state = crypto.randomBytes(16).toString('hex');
        oauthStates.set(state, { createdAt: Date.now(), silent });

        const url = new URL(DISCORD_OAUTH_URL);
        url.searchParams.set('client_id', oauthClientId());
        url.searchParams.set('redirect_uri', oauthRedirectUri(req));
        url.searchParams.set('response_type', 'code');
        // ط§ظ„طµظ„ط§ط­ظٹط§طھ ط§ظ„ظ…ط·ظ„ظˆط¨ط©: identify (ظ‡ظˆظٹطھظƒ) + guilds (ظ‚ط§ط¦ظ…ط© ط³ظٹط±ظپط±ط§طھظƒ)
        url.searchParams.set('scope', OAUTH_SCOPES);
        url.searchParams.set('state', state);
        if (silent) url.searchParams.set('prompt', 'none');

        res.redirect(url.toString());
    });

    // ط§ظ„ط®ط·ظˆط© 2: ط¯ظٹط³ظƒظˆط±ط¯ ظٹط±ط¬ظ‘ط¹ظ†ط§ ط¨ط§ظ„ظƒظˆط¯ ظپظ†ظ‚ط±ط£ ط§ظ„ط­ط³ط§ط¨ ظˆظ†ظپطھط­ ظ„ظ‡ ط¬ظ„ط³ط©
    const handleAuthCallback = async (req, res) => {
        const code = String(req.query.code || '');
        const state = String(req.query.state || '');
        const denied = String(req.query.error || '');

        const saved = oauthStates.get(state);
        if (state) oauthStates.delete(state);

        // 1) ظ„ط§ط²ظ… ط§ظ„ظ€ state ظٹظƒظˆظ† طµط­ظٹط­ ظˆط؛ظٹط± ظ…ط³طھط¹ظ…ظ„ (ط­ظ…ط§ظٹط© ظ…ظ† طھط²ظˆظٹط± ط§ظ„ط·ظ„ط¨)
        if (!saved || Date.now() - saved.createdAt > OAUTH_STATE_TTL) {
            notifyFailedLogin(req, 'ط­ط§ظ„ط© OAuth ط؛ظٹط± طµط§ظ„ط­ط© ط£ظˆ ظ…ظ†طھظ‡ظٹط©.').catch(() => {});
            return authErrorRedirect(res, 'ط§ظ†طھظ‡طھ طµظ„ط§ط­ظٹط© ظ…ط­ط§ظˆظ„ط© ط§ظ„ط¯ط®ظˆظ„. ط¬ط±ظ‘ط¨ ظ…ط±ط© ط«ط§ظ†ظٹط©.');
        }

        // 2) ظ…ط­ط§ظˆظ„ط© طµط§ظ…طھط©: ظ„ظˆ ط¯ظٹط³ظƒظˆط±ط¯ ظ…ط§ ظˆط§ظپظ‚ (ط؛ظٹط± ظ…طµط±ظ‘ط­) â†’ ظ†ظƒظ…ظ‘ظ„ ط¨ط§ظ„ط·ط±ظٹظ‚ط© ط§ظ„ط¹ط§ط¯ظٹط©
        if (denied && saved.silent && (denied === 'interaction_required' || denied === 'consent_required')) {
            return res.redirect('/api/auth/login');
        }

        if (denied) {
            notifyFailedLogin(req, `ط±ظپط¶ ط§ظ„ظ…ط³طھط®ط¯ظ… طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ (${denied}).`).catch(() => {});
            return authErrorRedirect(res, 'ط±ظپط¶طھ ط¯ط®ظˆظ„ ط­ط³ط§ط¨ ط¯ظٹط³ظƒظˆط±ط¯. ط¬ط±ظ‘ط¨ ظ…ط±ط© ط«ط§ظ†ظٹط©.');
        }

        if (!code) return authErrorRedirect(res, 'ظ…ط§ ظˆطµظ„ ظƒظˆط¯ ط§ظ„ط¯ط®ظˆظ„ ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯.');

        // ===== 1) ط§ط³طھط¨ط¯ط§ظ„ ظƒظˆط¯ ط§ظ„طھط­ظ‚ظ‚ ط¨ط±ظ…ط² ط§ظ„ظˆطµظˆظ„ (Access Token) =====
        // ظ…ظ„ط§ط­ط¸ط©: ظ†ظ‚ط·ط© /oauth2/token ظپظٹ ط¯ظٹط³ظƒظˆط±ط¯ طھظ‚ط¨ظ„ form-urlencoded ظپظ‚ط·طŒ
        // ظپط¥ط±ط³ط§ظ„ JSON ظٹط¹ط·ظٹ 400 ط¨ط¯ظˆظ† ط³ط¨ط¨ ظˆط§ط¶ط­.
        let oauth;
        let account;
        try {
            oauth = await discordRequest(`${DISCORD_API}/oauth2/token`, {
                method: 'POST',
                form: true,
                body: {
                    client_id: oauthClientId(),
                    client_secret: oauthClientSecret(),
                    grant_type: 'authorization_code',
                    code,
                    redirect_uri: oauthRedirectUri(req)
                }
            });

            if (!oauth?.access_token) throw new Error('ظ…ط§ ظˆطµظ„ access_token ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯.');

            // ===== 2) ظ‚ط±ط§ط،ط© ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ… ظ…ظ† ط±ظ…ط² ط§ظ„ظˆطµظˆظ„ =====
            account = await discordRequest(`${DISCORD_API}/users/@me`, {
                headers: { Authorization: `Bearer ${oauth.access_token}` }
            });
        } catch (e) {
            const reason = safeLogValue(e.message, 200);
            notifyFailedLogin(req, `ظپط´ظ„ طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„: ${reason}`).catch(() => {});
            return authErrorRedirect(res, `طھط¹ط°ظ‘ط± طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ط¨ط¯ظٹط³ظƒظˆط±ط¯. ط§ظ„ط³ط¨ط¨: ${reason}`);
        }

        if (!account?.id) return authErrorRedirect(res, 'ظ…ط§ ظ‚ط¯ط±ظ†ط§ ظ†ظ‚ط±ط£ ط­ط³ط§ط¨ظƒ ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯.');

        // ===== 3) ط¬ظ„ط¨ ظ‚ط§ط¦ظ…ط© ط§ظ„ط³ظٹط±ظپط±ط§طھ ظ…ظ† /users/@me/guilds ط«ظ… ط§ظ„ظپظ„طھط±ط© ط¨طµظ„ط§ط­ظٹط© Administrator =====
        let oauthGuilds = [];
        try {
            const raw = await discordRequest(`${DISCORD_API}/users/@me/guilds`, {
                headers: { Authorization: `Bearer ${oauth.access_token}` }
            });
            oauthGuilds = filterAdminGuilds(raw);
        } catch (e) {
            notifyFailedLogin(req, `طھط¹ط°ظ‘ط± ط¬ظ„ط¨ ط§ظ„ط³ظٹط±ظپط±ط§طھ: ${safeLogValue(e.message, 200)}`).catch(() => {});
            // ظ…ط§ ظ†ظ…ظ†ط¹ ط§ظ„ط¯ط®ظˆظ„ â€” ط§ظ„ظپظ„طھط±ط© ط§ظ„ط­ظ‚ظٹظ‚ظٹط© طھطھظ… ط¹ظ„ظ‰ ط¨ظٹط§ظ†ط§طھ ط§ظ„ط¨ظˆطھ
        }

        const userId = String(account.id);

        // ===== 4) ط­ظپط¸ ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ… + ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ظپظ„طھط±ط© ط¯ط§ط®ظ„ ط§ظ„ط¬ظ„ط³ط© =====
        req.session.user = {
            userId,
            username: account.username || null,
            globalName: account.global_name || null,
            avatar: account.avatar || null,
            accessToken: oauth.access_token,
            // ظ†ط­ظپط¸ظ‡ ط¹ط´ط§ظ† ظ†ظ‚ط¯ط± ظ†ط¬ط¯ط¯ ط§ظ„طھظˆظƒظ† ط¨ط¹ط¯ ظ…ط§ ظٹظ†طھظ‡ظٹ â€” ط¨ط¯ظˆظ†ظ‡ طھظپظ‚ط¯
            // ظ‚ط§ط¦ظ…ط© "ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ„ظٹ ط§ظ„ط¨ظˆطھ ظ…ظˆ ط¯ط§ط®ظ„ظ‡ط§" ط¨ط¹ط¯ ظƒظ… ظٹظˆظ…
            refreshToken: oauth.refresh_token || null,
            tokenType: oauth.token_type || 'Bearer',
            scopes: oauth.scope || OAUTH_SCOPES,
            guilds: oauthGuilds,
            guildsFetchedAt: Date.now(),
            loggedInAt: Date.now()
        };

        // ظƒظˆظƒظٹ ظ…ظˆظ‚ظ‘ط¹ ط¥ط¶ط§ظپظٹ ظ„طھظˆط§ظپظ‚ ط§ظ„ط¬ظ„ط³ط§طھ ط§ظ„ظ‚ط¯ظٹظ…ط© ظ…ط¹ ط§ظ„ظ€ endpoints ط§ظ„ط³ط§ط¨ظ‚ط©
        const token = signToken({ userId, at: Date.now() });
        sessions.set(token, { userId, createdAt: Date.now() });

        notifyDashboardLogin(req, userId, account).catch(() => {});

        // ط¬ظ‡ظ‘ط² ط§ظ„ط³ظٹط±ظپط±ط§طھ ظ„ط­ط³ط§ط¨ ط§ظ„ظ…ط³طھط®ط¯ظ… ط£ظˆظ„ ظ…ط§ ظٹط¯ط®ظ„ (ط¨ط¯ظˆظ† ظ…ط§ ظٹط³طھظ†ظ‰)
        refreshServersInBackground(userId);

        res.setHeader('Set-Cookie', sessionCookie(req, token, Math.floor(SESSION_TTL / 1000)));
        return res.redirect('/#home');
    };

    for (const path of CALLBACK_PATHS) app.get(path, handleAuthCallback);

    // ظ‡ظ„ طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ط¬ط§ظ‡ط²طں + طھط´ط®ظٹطµ ظƒط§ظ…ظ„ (ط§ظ„ظˆط§ط¬ظ‡ط© طھط¹ط±ط¶ظ‡ ظ„ظ„ط²ط§ط¦ط±)
    app.get('/api/auth/status', (req, res) => {
        res.set('Cache-Control', 'no-store');

        const ready = oauthReady();

        res.json({
            ok: true,
            ready,
            quick: false,
            clientId: oauthClientId() || null,
            clientIdSource: oauthClientIdSource(),
            hasSecret: Boolean(oauthClientSecret()),
            dashboardUrl: detectPublicOrigin(req),
            redirectUri: oauthRedirectUri(req),
            ip: clientIp(req),
            missing: ready ? [] : oauthMissing(),
            hint: oauthHint(),
            loggedIn: Boolean(hasSession(req))
        });
    });

    app.post('/api/logout', (req, res) => {
        const s = hasSession(req);
        if (s?.token) sessions.delete(s.token);

        const done = () => {
            res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
            res.clearCookie(SESSION_COOKIE_NAME);
            res.json({ ok: true });
        };

        if (!req?.session) return done();

        // ظ†ط±ط¯ظ‘ ط¨ط¹ط¯ ظ…ط§ ظٹطھظ… ط­ط°ظپ ط§ظ„ط¬ظ„ط³ط© ط¹ط´ط§ظ† ظƒظˆظƒظٹ dash.sid ظٹظ†ظ…ط³ط­ ظپظٹ ظ†ظپط³ ط§ظ„ط±ط¯
        let answered = false;
        const once = () => { if (!answered) { answered = true; done(); } };

        try {
            req.session.destroy(() => once());
        } catch {
            once();
        }

        setTimeout(once, 1500).unref?.();
    });

    // ======================================================
    // ط¥ط±ط³ط§ظ„ ط¨ظٹط§ظ†ط§طھ ط§ظ„ط¬ظ„ط³ط© ط¥ظ„ظ‰ ط§ظ„ظˆط§ط¬ظ‡ط© ط§ظ„ط£ظ…ط§ظ…ظٹط©:
    // ط¨ظٹط§ظ†ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ… + ظ‚ط§ط¦ظ…ط© ط§ظ„ط³ظٹط±ظپط±ط§طھ (ط§ظ„ظ…ظپظ„طھط±ط© ط¹ظ„ظ‰ طµظ„ط§ط­ظٹط© Administrator)
    // ======================================================
    app.get('/api/session', async (req, res) => {
        const s = hasSession(req);
        if (!s) return res.status(401).json({ ok: false, error: 'ط؛ظٹط± ظ…ط³ط¬ظ„.' });

        const data = req.session?.user || null;

        if (await isDashboardRevoked(s.userId)) {
            if (req?.session) req.session.destroy(() => {});
            res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
            return res.status(403).json({ ok: false, error: 'طھظ… ط¥ظ„ط؛ط§ط، طھظپط¹ظٹظ„ ط­ط³ط§ط¨ظƒ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯.' });
        }

        // ط³ظٹط±ظپط±ط§طھ ط§ظ„ط¨ظˆطھ ط§ظ„ط­ظ‚ظٹظ‚ظٹط© (ط§ظ„ظ…طµط¯ط± ط§ظ„ط£ط³ط§ط³ظٹ ظ„ظ„طµظ„ط§ط­ظٹط§طھ)
        const live = await accessibleServers(s.userId, req.query.refresh === '1');

        // ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ… ظ…ظ† ط¯ظٹط³ظƒظˆط±ط¯ (ظ…طھط¬ط¯ط¯ط© ظƒظ„ 30 ط¯ظ‚ظٹظ‚ط©) â€” طھط´ظ…ظ„ ط§ظ„ظ„ظٹ ط§ظ„ط¨ظˆطھ ظ…ظˆ ط¯ط§ط®ظ„ظ‡ط§
        const oauthGuilds = await sessionOAuthGuilds(req, req.query.refresh === '1');

        // ط§ظ„ظ‚ط§ط¦ظ…ط© ط§ظ„ظ…ظˆط­ظ‘ط¯ط©: ط¯ط§ط®ظ„ظ‡ط§ ط§ظ„ط¨ظˆطھ + ط§ظ„ظ„ظٹ ظ…ظˆ ط¯ط§ط®ظ„ظ‡ط§طŒ ظ…ط¹ ط¹ظ„ط§ظ…ط© botInside
        const guilds = mergeUserServers(live, oauthGuilds);
        const adminIds = oauthGuilds.map(g => String(g.id));

        if (req?.session && data) {
            data.guildsLive = guilds;
            data.lastSeenAt = Date.now();
        }

        res.json({
            ok: true,
            user: {
                id: s.userId,
                username: data?.username || null,
                globalName: data?.globalName || null,
                avatar: data?.avatar || null,
                scopes: data?.scopes || OAUTH_SCOPES,
                loggedInAt: data?.loggedInAt || null
            },
            guilds,
            adminGuilds: adminIds,
            stats: dashboardStats(oauthGuilds, live),
            bot: botSnapshot(),
            counts: {
                guilds: guilds.length,
                adminGuilds: adminIds.length,
                botInside: guilds.filter(g => g.botInside).length,
                botOutside: guilds.filter(g => !g.botInside).length
            },
            isOwner: isBotOwner(s.userId),
            canManageProtections: (isBotOwner(s.userId) || (s.userId && client.guilds.cache.some(g => { const m = g.members.cache.get(String(s.userId)); return m && isAboveBotRole(m,g); }))),
            staffRoleName: STAFF_ROLE_NAME
        });
    });

    app.get('/api/me', async (req, res) => {
        const s = hasSession(req);
        if (!s) return res.status(401).json({ ok: false, error: 'ط؛ظٹط± ظ…ط³ط¬ظ„.' });

        const me = await requireUser(req, res);
        if (!me) return;

        if (await isDashboardRevoked(me.userId)) {
            res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
            return res.status(403).json({ ok: false, error: 'طھظ… ط¥ظ„ط؛ط§ط، طھظپط¹ظٹظ„ ط­ط³ط§ط¨ظƒ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯.' });
        }

        const user = await client.users.fetch(me.userId).catch(() => null);
        if (!user) return res.status(404).json({ ok: false, error: 'ظ„ظ… ظٹطھظ… ط§ظ„ط¹ط«ظˆط± ط¹ظ„ظ‰ ط§ظ„ظ…ط³طھط®ط¯ظ….' });

        res.json({
            ok: true,
            user: {
                id: user.id,
                username: user.username,
                tag: user.tag,
                avatar: user.displayAvatarURL({ size: 256 }),
                isOwner: ownerRecipients().includes(user.id)
            }
        });
    });

    // ======================================================
    // ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³طھط®ط¯ظ…: ط§ظ„ظ„ظٹ ط§ظ„ط¨ظˆطھ ط¯ط§ط®ظ„ظ‡ط§ + ط§ظ„ظ„ظٹ ظ…ظˆ ط¯ط§ط®ظ„ظ‡ط§
    // (ظƒظ„ ظˆط§ط­ط¯ ظٹط±ظ‰ ط³ظٹط±ظپط±ط§طھظ‡ ظپظ‚ط·)
    // ======================================================

    app.get('/api/servers', async (req, res) => {
        const me = await requireUser(req, res);
        if (!me) return;

        const force = req.query.refresh === '1';
        const live = await accessibleServers(me.userId, force);
        const oauthGuilds = await sessionOAuthGuilds(req, force);
        const guilds = mergeUserServers(live, oauthGuilds);

        res.json({
            ok: true,
            guilds,
            adminGuilds: oauthGuilds.map(g => String(g.id)),
            cached: !force,
            staffRoleName: STAFF_ROLE_NAME,
            canManageProtections: true
        });
    });

    // ======================================================
    // ط¨ظٹط§ظ†ط§طھ ط³ظٹط±ظپط± ظˆط§ط­ط¯ + ط¥ط¹ط¯ط§ط¯ط§طھظ‡
    // ======================================================

    app.get('/api/server/:guildId', async (req, res) => {
        try {
            const ctx = await requireGuild(req, res, hasSession(req)?.userId);
        if (!ctx) return;
        const { guild } = ctx;

        const settings = await getSettings(guild.id);
        ensureProtections(settings);

        const channels = guild.channels.cache
            .filter(c => [ChannelType.GuildText, ChannelType.GuildVoice, ChannelType.GuildCategory, ChannelType.GuildAnnouncement].includes(c.type))
            .sort((a, b) => (a.position - b.position) || ((a.type === ChannelType.GuildCategory ? -1 : 1) - (b.type === ChannelType.GuildCategory ? -1 : 1)))
            .map(c => ({
                id: c.id,
                name: c.name,
                type: c.type,
                parentId: c.parentId,
                position: c.position
            }));

        const roles = guild.roles.cache
            .filter(r => r.id !== guild.id)
            .sort((a, b) => b.position - a.position)
            .map(r => ({
                id: r.id,
                name: r.name,
                color: r.hexColor,
                position: r.position,
                managed: r.managed,
                permissions: String(r.permissions?.bitfield ?? 0n)
            }));

        res.json({
            ok: true,
            guild: {
                id: guild.id,
                name: guild.name,
                icon: guild.iconURL({ size: 512 }),
                banner: guild.bannerURL({ size: 512 }),
                memberCount: guild.memberCount,
                ownerId: guild.ownerId,
                boostCount: guild.premiumSubscriptionCount,
                boostTier: guild.premiumTier,
                description: guild.description
            },
            channels,
            roles,
            settings: jsonSettings(settings),
            staffRoleName: STAFF_ROLE_NAME,
            // ًں”’ ط§ظ„ظˆط§ظٹطھ ظ„ظٹط³طھ: ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ ط£ظˆ ط±ط§ط¹ظٹ ط§ظ„ط³ظٹط±ظپط± ظپظ‚ط·
            canManageWhitelist: isWhitelistManager(hasSession(req)?.userId, guild),
            // ًں”’ ط¥ط¹ط¯ط§ط¯ط§طھ ط§ظ„ط­ظ…ط§ظٹط©: ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ (ط§ظ„ظٹ ط±طھظ‘ط¨ ط§ظ„ط¨ظˆطھ) ظپظ‚ط·
            canManageProtections: true,
            botInside: true
        });
        } catch (error) {
            console.error('Dashboard server load error:', error);
            if (!res.headersSent) {
                res.status(500).json({ ok: false, error: 'طھط¹ط°ط± طھط­ظ…ظٹظ„ ط¨ظٹط§ظ†ط§طھ ط§ظ„ط³ظٹط±ظپط±. ط£ط¹ط¯ ط§ظ„ظ…ط­ط§ظˆظ„ط©.' });
            }
        }
    });

    // ط¨ط­ط« ط¹ظ† ط£ط¹ط¶ط§ط،
    app.get('/api/server/:guildId/members', async (req, res) => {
        const ctx = await requireGuild(req, res, hasSession(req)?.userId);
        if (!ctx) return;
        const { guild } = ctx;

        const query = String(req.query.q || '').trim().toLowerCase();

        const members = searchGuildMembers(guild, query);

        res.json({
            ok: true,
            members: members.map(m => ({
                id: m.user.id,
                username: m.user.username,
                tag: m.user.tag,
                avatar: m.user.displayAvatarURL({ size: 128 }),
                roles: m.roles.cache.map(r => r.id),
                joinedAt: m.joinedTimestamp
            })).slice(0, 25),
            complete: true
        });
    });

    // ======================================================
    // ًں”— ط§ط®طھطµط§ط±ط§طھ ط§ظ„ط³ظٹط±ظپط± (ط­ظ…ط§ظٹط© ط§ظ„ط§ط®طھطµط§ط±)
    // ======================================================

    function mapInvite(invite, guild) {
        const channel = invite.channel || null;

        return {
            code: invite.code,
            url: `https://discord.gg/${invite.code}`,
            channelId: channel?.id || null,
            channelName: channel?.name || 'ط¨ط¯ظˆظ† ط±ظˆظ…',
            inviterId: invite.inviter?.id || null,
            uses: Number(invite.uses || 0),
            maxUses: Number(invite.maxUses || 0),
            memberCount: Number(invite.memberCount || 0),
            temporary: !!invite.temporary,
            age: invite.createdTimestamp || null,
            guildId: guild?.id || null
        };
    }

    // ظ‚ط§ط¦ظ…ط© ط§ط®طھطµط§ط±ط§طھ ط§ظ„ط³ظٹط±ظپط± (ظٹط­طھط§ط¬ طµظ„ط§ط­ظٹط© ط¥ط¯ط§ط±ط© ط§ظ„ط³ظٹط±ظپط±)
    app.get('/api/server/:guildId/invites', async (req, res) => {
        try {
            const ctx = await requireGuild(req, res, hasSession(req)?.userId);
            if (!ctx) return;
            const { guild } = ctx;

            const settings = await getSettings(guild.id);
            ensureProtections(settings);
            const prot = settings.protections.invites || {};

            const invites = await guild.invites.fetch().catch(() => null);

            if (!invites) {
                return res.status(403).json({
                    ok: false,
                    error: 'ظ…ط§ ط£ظ‚ط¯ط± ط£ط¬ظٹط¨ ط§ط®طھطµط§ط±ط§طھ ط§ظ„ط³ظٹط±ظپط± â€” طھط£ظƒط¯ ظ…ظ† طµظ„ط§ط­ظٹط© آ«ط¥ظ†ط´ط§ط، ط¯ط¹ظˆط©آ» ظ„ظ„ط¨ظˆطھ.'
                });
            }

            const list = Array.from(invites.values())
                .filter(i => i.channel)
                .sort((a, b) => (b.uses || 0) - (a.uses || 0))
                .map(i => ({
                    ...mapInvite(i, guild),
                    protected: i.code === prot.code
                }));

            res.json({
                ok: true,
                invites: list,
                protection: {
                    enabled: !!prot.enabled,
                    code: prot.code || null,
                    channelId: prot.channelId || null,
                    action: prot.action || 'ban'
                }
            });
        } catch (error) {
            console.error('Dashboard invites load error:', error);
            res.status(500).json({ ok: false, error: error.message });
        }
    });

    // طھط¹ظٹظٹظ† / طھط¹ط·ظٹظ„ ط§ط®طھطµط§ط± ظ…ط­ظ…ظٹ: { mode: auto|assign|create|off, code, channelId }
    // ًں”’ ط­ظ…ط§ظٹط© ط§ظ„ط§ط®طھطµط§ط± = ط¥ط¹ط¯ط§ط¯ ط­ظ…ط§ظٹط© â†’ ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ ظپظ‚ط·
    app.post('/api/server/:guildId/invites', express.json(), async (req, res) => {
        try {
            const ctx = await requireGuild(req, res, hasSession(req)?.userId);
            if (!ctx) return;
            const { guild } = ctx;

            if (!isBotOwner(ctx.s.userId)) {
                return res.status(403).json({
                    ok: false,
                    error: 'ًں”’ ط­ظ…ط§ظٹط© ط§ظ„ط§ط®طھطµط§ط± ط¥ط¹ط¯ط§ط¯ ط­ظ…ط§ظٹط© â€” ظ„ظ„ظ…ط§ظ„ظƒ (ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ) ظپظ‚ط·.'
                });
            }

            const settings = await getSettings(guild.id);
            ensureProtections(settings);
            const prot = settings.protections.invites;

            const mode = String(req.body?.mode || 'auto');
            const code = String(req.body?.code || '').trim();
            const channelId = String(req.body?.channelId || '').trim();

            // ط¥ظٹظ‚ط§ظپ ط§ظ„ط­ظ…ط§ظٹط©
            if (mode === 'off') {
                prot.enabled = false;
                await settings.save();
                logDashboard(guild.id, ctx.s.userId, 'ط¥ظٹظ‚ط§ظپ ط­ظ…ط§ظٹط© ط§ظ„ط§ط®طھطµط§ط±', 'invites:off');
                return res.json({ ok: true, settings: jsonSettings(settings), protection: { enabled: false } });
            }

            let target = null;

            if (mode === 'assign') {
                if (!code) {
                    return res.status(400).json({ ok: false, error: 'ط§ط®طھط± ط§ظ„ط§ط®طھطµط§ط± ط§ظ„ظ…ط±ط§ط¯ ط­ظ…ط§ظٹطھظ‡.' });
                }

                const invites = await guild.invites.fetch().catch(() => null);
                if (!invites) {
                    return res.status(403).json({ ok: false, error: 'ظ…ط§ ط£ظ‚ط¯ط± ط£ط¬ظٹط¨ ط§ط®طھطµط§ط±ط§طھ ط§ظ„ط³ظٹط±ظپط± (طµظ„ط§ط­ظٹط© ط§ظ„ط¨ظˆطھ ظ†ط§ظ‚طµط©).' });
                }

                target = Array.from(invites.values()).find(i => i.code === code) || null;

                if (!target) {
                    return res.status(400).json({ ok: false, error: 'ظ‡ط°ط§ ط§ظ„ط§ط®طھطµط§ط± ظ…ط§ ظ…ظˆط¬ظˆط¯ ط¨ط§ظ„ط³ظٹط±ظپط± â€” ط­ط¯ظ‘ط« ظ‚ط§ط¦ظ…ط© ط§ظ„ط§ط®طھطµط§ط±ط§طھ.' });
                }
            }

            if (mode === 'create') {
                const channel = channelId
                    ? guild.channels.cache.get(channelId)
                    : guild.channels.cache.find(c => c.isTextBased() && !c.isThread());

                if (!channel || !channel.isTextBased()) {
                    return res.status(400).json({ ok: false, error: 'ط§ط®طھط± ط±ظˆظ… ظ†طµظٹ طµط­ظٹط­ ظ„ط¥ظ†ط´ط§ط، ط§ظ„ط§ط®طھطµط§ط±.' });
                }

                const created = await channel.createInvite({
                    maxAge: 0,
                    maxUses: 0,
                    reason: '[Anti-Nuke] ط­ظ…ط§ظٹط© ط§ط®طھطµط§ط± ط§ظ„ط³ظٹط±ظپط±'
                }).catch(() => null);

                if (!created) {
                    return res.status(403).json({ ok: false, error: 'ظ…ط§ ط£ظ‚ط¯ط± ط£ظ†ط´ط¦ ط§ط®طھطµط§ط± â€” طھط£ظƒط¯ ظ…ظ† طµظ„ط§ط­ظٹط© ط§ظ„ط¨ظˆطھ ظپظٹ ط§ظ„ط±ظˆظ….' });
                }

                target = created;
            }

            // auto: ط¨ط¯ظˆظ† code ظ…ط­ط¯ط¯ â†’ ظ†ظپط³ ط³ظ„ظˆظƒ /protect invites
            if (!target) {
                const invites = await guild.invites.fetch().catch(() => null);
                const existing = invites
                    ? Array.from(invites.values())
                        .filter(i => i.channel)
                        .sort((a, b) => (b.uses || 0) - (a.uses || 0))[0]
                    : null;

                if (existing) {
                    target = existing;
                } else {
                    const channel = channelId
                        ? guild.channels.cache.get(channelId)
                        : guild.channels.cache.find(c => c.isTextBased() && !c.isThread());

                    if (channel?.isTextBased()) {
                        target = await channel.createInvite({
                            maxAge: 0,
                            maxUses: 0,
                            reason: '[Anti-Nuke] ط­ظ…ط§ظٹط© ط§ط®طھطµط§ط± ط§ظ„ط³ظٹط±ظپط±'
                        }).catch(() => null);
                    }
                }
            }

            if (!target) {
                return res.status(400).json({
                    ok: false,
                    error: 'ظ…ط§ ظپظٹظ‡ ط£ظٹ ط§ط®طھطµط§ط± ط¨ط§ظ„ط³ظٹط±ظپط±. ط§ط®طھط± ط±ظˆظ… ظ†طµظٹ ظˆط£ظ†ط§ ط£ط³ظˆظٹ ط§ط®طھطµط§ط± ظˆط£ط­ظ…ظٹظ‡.'
                });
            }

            prot.enabled = true;
            prot.code = target.code;
            prot.channelId = target.channel?.id || prot.channelId || null;

            await settings.save();
            ensureProtections(settings);
            logDashboard(guild.id, ctx.s.userId, 'طھط¹ظٹظٹظ† ط§ط®طھطµط§ط± ظ…ط­ظ…ظٹ', `invites:${target.code}`);

            res.json({
                ok: true,
                settings: jsonSettings(settings),
                code: target.code,
                channelId: prot.channelId,
                message: `âœ… طھظ… ط­ظ…ط§ظٹط© ط§ظ„ط§ط®طھطµط§ط± discord.gg/${target.code}`
            });
        } catch (error) {
            console.error('Dashboard invite protection error:', error);
            res.status(500).json({ ok: false, error: error.message });
        }
    });

    // ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„طھظٹ ظپظٹظ‡ط§ ط§ظ„ط¨ظˆطھ (ظ„ظƒظ„ ط§ظ„ظ…ط³طھط®ط¯ظ…ظٹظ†) â€” ظ„ظ„طھظˆط¶ظٹط­ ظپظ‚ط·
    app.get('/api/stats', (req, res) => {
        const bot = botSnapshot();
        res.set('Cache-Control', 'no-store');
        res.json({
            ok: true,
            servers: bot.servers,
            members: bot.members,
            uptimeMs: bot.uptimeMs,
            ready: bot.ready
        });
    });

    // ط³ط¬ظ„ طھط¹ط¯ظٹظ„ط§طھ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ (ظ…ظ† ط¹ط¯ظ‘ظ„ ظ…ط§ط°ط§ ظˆظ…طھظ‰)
    app.get('/api/server/:guildId/dashboard-logs', async (req, res) => {
        const ctx = await requireGuild(req, res, hasSession(req)?.userId);
        if (!ctx) return;
        const { guild } = ctx;

        const limit = Math.min(Number(req.query.limit) || 50, 200);
        const logs = await DashboardLog.find({ guildId: guild.id })
            .sort({ createdAt: -1 })
            .limit(limit)
            .catch(() => []);

        res.json({
            ok: true,
            logs: logs.map(l => ({
                id: l._id,
                userId: l.userId,
                username: l.username,
                action: l.action,
                details: l.details,
                createdAt: l.createdAt
            }))
        });
    });

    // ======================================================
    // طھط­ط¯ظٹط« ط§ظ„ط¥ط¹ط¯ط§ط¯ط§طھ
    // ًں”’ ظ‚ط³ظ… "protections" (ط¥ط¹ط¯ط§ط¯ط§طھ ط§ظ„ط­ظ…ط§ظٹط©) = ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ ظپظ‚ط·
    //    ط£ظٹ ط¥ط¯ظ…ظ† ط«ط§ظ†ظٹ ظٹظ‚ط¯ط± ظٹط¯ط®ظ„ ظˆظٹط´ظˆظپطŒ ط¨ط³ ظ…ط§ ظٹظ‚ط¯ط± ظٹط¹ط¯ظ‘ظ„ ط­ط¯ظˆط¯ ط£ظˆ ط¹ظ‚ظˆط¨ط§طھ ط§ظ„ط­ظ…ط§ظٹط©.
    // ======================================================

    const OWNER_ONLY_SECTIONS = new Set([]); // protections editable by dashboard managers (above bot role)

    app.post('/api/server/:guildId/settings', express.json(), async (req, res) => {
        const ctx = await requireGuild(req, res, hasSession(req)?.userId);
        if (!ctx) return;
        const { guild } = ctx;

        const section = req.body?.section;

        if (!section) {
            return res.status(400).json({ ok: false, error: 'ط§ظ„ظ‚ط³ظ… ظ…ط·ظ„ظˆط¨.' });
        }

        if (OWNER_ONLY_SECTIONS.has(section) && !isBotOwner(ctx.s.userId)) {
            return res.status(403).json({
                ok: false,
                error: 'ًں”’ ط¥ط¹ط¯ط§ط¯ط§طھ ط§ظ„ط­ظ…ط§ظٹط© ظ„ظ„ظ…ط§ظ„ظƒ (ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ) ظپظ‚ط· â€” طھظ‚ط¯ط± طھط´ظˆظپظ‡ط§ ط¨ط³ ظ…ط§ طھظ‚ط¯ط± طھط¹ط¯ظ‘ظ„ظ‡ط§.'
            });
        }

        const settings = await getSettings(guild.id);
        ensureProtections(settings);

        const data = req.body?.data || {};

        try {
            if (section === 'welcome') {
                if (data.enabled !== undefined) settings.welcome.enabled = !!data.enabled;
                if (data.channelId !== undefined) settings.welcome.channelId = data.channelId || null;
                if (data.message !== undefined) settings.welcome.message = String(data.message || '');
                if (data.cardEnabled !== undefined) settings.welcome.cardEnabled = !!data.cardEnabled;
                if (data.image !== undefined) settings.welcome.image = data.image || null;
                if (settings.welcome.enabled && data.enabled) {
                    settings.welcome.enabled = true;
                }
                if (data.enabled && !settings.welcome.channelId) {
                    return res.status(400).json({ ok: false, error: 'ط§ط®طھط± ط±ظˆظ… ط§ظ„طھط±ط­ظٹط¨ ط£ظˆظ„ط§ظ‹.' });
                }
            }

            else if (section === 'logs') {
                if (typeof data === 'object') {
                    for (const [key, chId] of Object.entries(data)) {
                        if (settings.logs[key] !== undefined) {
                            settings.logs[key] = chId || null;
                        }
                    }
                }
            }

            else if (section === 'protections') {
                if (typeof data === 'object') {
                    for (const [key, val] of Object.entries(data)) {
                        if (!settings.protections[key] || typeof val !== 'object') continue;

                        // ط­ط¯ظˆط¯ ظƒظ„ ظ…ظ‚ظٹط§ط³: { limit: ط±ظ‚ظ…, action: ط¹ظ‚ظˆط¨ط© }
                        const metrics = {};
                        if (val.metrics && typeof val.metrics === 'object') {
                            for (const [metricKey, metricVal] of Object.entries(val.metrics)) {
                                if (typeof metricVal === 'number' && Number.isFinite(metricVal)) {
                                    metrics[metricKey] = Math.max(1, Math.min(100000, Math.round(metricVal)));
                                } else if (metricVal && typeof metricVal === 'object') {
                                    if (typeof metricVal.limit === 'number' && Number.isFinite(metricVal.limit)) {
                                        metrics[metricKey] = Math.max(1, Math.min(100000, Math.round(metricVal.limit)));
                                    }
                                }
                            }
                        }

                        // ط¹ظ‚ظˆط¨ط© ط§ظ„ظ…ظ‚ظٹط§ط³: ظ‚ظٹظ…ط© ط£ط³ط§ط³ظٹط© ط£ظˆ âڑ، ط§ط®طھطµط§ط± ط¨طµظٹط؛ط© shortcut:<name>
                        const metricActions = {};
                        for (const [metricKey, action] of Object.entries(val.metricActions || {})) {
                            if (typeof action !== 'string') continue;

                            const shortcutValue = resolveShortcutAction(action, settings);
                            if (shortcutValue) {
                                metricActions[metricKey] = shortcutValue;
                                continue;
                            }

                            if (PROTECTION_ACTIONS.includes(action)) metricActions[metricKey] = action;
                        }

                        // ط¹ظ‚ظˆط¨ط© ط¹ط§ظ…ط© ط§ط®طھظٹط§ط±ظٹط© (طھظڈط³طھط®ط¯ظ… ط¥ظ† ظ…ط§ ط­ط¯ظ‘ط¯ ط¹ظ‚ظˆط¨ط© ظ„ظƒظ„ ظ…ظ‚ظٹط§ط³)
                        const globalShortcut = resolveShortcutAction(val.action, settings);
                        if (globalShortcut) {
                            val.action = globalShortcut;
                        } else if (typeof val.action === 'string' && PROTECTION_ACTIONS.includes(val.action)) {
                            val.action = val.action;
                        } else {
                            delete val.action;
                        }

                        delete val.metrics;
                        delete val.metricActions;

                        // ًں”— ط­ظ…ط§ظٹط© ط§ظ„ط§ط®طھطµط§ط±: ظ†طھط¹ط§ظ…ظ„ ظ…ط¹ ظƒظˆط¯ ط§ظ„ط§ط®طھطµط§ط± ظˆط§ظ„ط±ظˆظ… ظˆط§ظ„ظˆط¶ط¹ ط§ظ„طµط§ط±ظ…
                        if (key === 'invites') {
                            if (val.code !== undefined) {
                                const code = String(val.code || '').trim().replace(/[^a-zA-Z0-9-]/g, '');
                                if (code) val.code = code;
                                else delete val.code;
                            }

                            if (val.channelId !== undefined) {
                                const chId = String(val.channelId || '').trim();
                                val.channelId = /^\d{15,21}$/.test(chId) ? chId : null;
                            }

                            delete val.strict; // ظ…ظ…ظ†ظˆط¹ ط§ظ„طھط¬ط§ظˆط² ط¯ط§ظٹظ… â€” ظ…ط§ ظ„ظ‡ ظ…ظپطھط§ط­

                            // طھظپط¹ظٹظ„ ط§ظ„ط­ظ…ط§ظٹط© ط¨ط¯ظˆظ† ظƒظˆط¯ = طھط¹ظٹظٹظ† طھظ„ظ‚ط§ط¦ظٹ ظ„ط£ظپط¶ظ„ ط§ط®طھطµط§ط± ط¨ط§ظ„ط³ظٹط±ظپط±
                            if (val.enabled === true && !settings.protections.invites?.code) {
                                const invites = await guild.invites.fetch().catch(() => null);
                                const best = invites
                                    ? Array.from(invites.values())
                                        .filter(i => i.channel)
                                        .sort((a, b) => (b.uses || 0) - (a.uses || 0))[0]
                                    : null;

                                if (best) {
                                    val.code = best.code;
                                    val.channelId = best.channel.id;
                                }
                            }
                        }

                        // ًںڑ¨ ط­ظ…ط§ظٹط© ط§ظ„ظ†طµط¨: ط§ظ„ط±ظˆظ…ط§طھ ط§ظ„ظ…ط­ظ…ظٹط© + ط§ظ„ظ‚ظˆط§ط¹ط¯
                        if (key === 'scams') {
                            if (val.channelIds !== undefined) {
                                const list = Array.isArray(val.channelIds) ? val.channelIds : [];
                                val.channelIds = [...new Set(
                                    list
                                        .map(id => String(id || '').trim())
                                        .filter(id => /^\d{15,21}$/.test(id))
                                )].slice(0, 25);
                            } else {
                                delete val.channelIds;
                            }

                            for (const rule of ['onTalk', 'onImage', 'onLink']) {
                                if (val[rule] !== undefined) val[rule] = !!val[rule];
                                else delete val[rule];
                            }

                            const nextChannels = val.channelIds !== undefined
                                ? val.channelIds
                                : (settings.protections.scams?.channelIds || []);

                            const nextRules = ['onTalk', 'onImage', 'onLink']
                                .map(r => (val[r] !== undefined ? val[r] : settings.protections.scams?.[r]))
                                .some(Boolean);

                            if (val.enabled === true && (!nextChannels.length || !nextRules)) {
                                return res.status(400).json({
                                    ok: false,
                                    error: nextChannels.length
                                        ? 'ط§ط®طھط± ظ‚ط§ط¹ط¯ط© ظˆط§ط­ط¯ط© ط¹ظ„ظ‰ ط§ظ„ط£ظ‚ظ„: ظƒظ„ط§ظ… ط£ظˆ طµظˆط±ط© ط£ظˆ ط±ط§ط¨ط·.'
                                        : 'ط§ط®طھط± ط±ظˆظ… ظ…ط­ظ…ظٹ ظˆط§ط­ط¯ ط¹ظ„ظ‰ ط§ظ„ط£ظ‚ظ„ ظ‚ط¨ظ„ ط§ظ„طھظپط¹ظٹظ„.'
                                });
                            }
                        }

                        settings.protections[key] = {
                            ...settings.protections[key],
                            ...val,
                            ...(Object.keys(metrics).length ? { metrics: { ...settings.protections[key].metrics, ...metrics } } : {}),
                            ...(Object.keys(metricActions).length ? { metricActions: { ...settings.protections[key].metricActions, ...metricActions } } : {})
                        };
                    }
                    settings.markModified('protections');
                }
            }

            else if (section === 'autoResponses') {
                if (data.trigger && data.response) {
                    const trigger = String(data.trigger);
                    const exists = settings.autoResponses.some(
                        x => normalizeText(x.trigger) === normalizeText(trigger)
                    );
                    if (exists) {
                        return res.status(400).json({ ok: false, error: 'ظ‡ط°ط§ ط§ظ„ط±ط¯ ط§ظ„طھظ„ظ‚ط§ط¦ظٹ ظ…ظˆط¬ظˆط¯ ظ…ط³ط¨ظ‚ط§ظ‹.' });
                    }
                    settings.autoResponses.push({
                        trigger,
                        response: String(data.response),
                        staffOnly: !!data.staffOnly
                    });
                } else if (data.removeIndex !== undefined) {
                    settings.autoResponses.splice(Number(data.removeIndex), 1);
                }
            }

            else if (section === 'shortcuts') {
                if (data.name && data.command) {
                    const exists = settings.shortcuts.some(
                        x => normalizeText(x.name) === normalizeText(String(data.name))
                    );
                    if (exists) {
                        return res.status(400).json({ ok: false, error: 'ظ‡ط°ط§ ط§ظ„ط§ط®طھطµط§ط± ظ…ظˆط¬ظˆط¯ ظ…ط³ط¨ظ‚ط§ظ‹.' });
                    }
                    settings.shortcuts.push({
                        name: String(data.name),
                        command: String(data.command)
                    });
                } else if (data.removeIndex !== undefined) {
                    settings.shortcuts.splice(Number(data.removeIndex), 1);
                }
            }

            else if (section === 'levelSettings') {
                if (data.enabled !== undefined) settings.levelSettings.enabled = !!data.enabled;
                if (data.messagesPerLevel !== undefined) settings.levelSettings.messagesPerLevel = Number(data.messagesPerLevel) || 50;
                if (data.rewardLevel !== undefined && data.rewardRole) {
                    settings.levelSettings.rewards.set(String(data.rewardLevel), String(data.rewardRole));
                    settings.markModified('levelSettings.rewards');
                }
                if (data.removeRewardLevel !== undefined) {
                    settings.levelSettings.rewards.delete(String(data.removeRewardLevel));
                    settings.markModified('levelSettings.rewards');
                }
            }

            else if (section === 'autoRole') {
                if (data.enabled !== undefined && !data.enabled) {
                    settings.autoRole.enabled = false;
                    settings.autoRole.roleId = null;
                } else if (data.roleId) {
                    settings.autoRole.enabled = true;
                    settings.autoRole.roleId = String(data.roleId);
                }
            }

            else if (section === 'whitelist') {
                // ًں”’ ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ ط£ظˆ ط±ط§ط¹ظٹ ط§ظ„ط³ظٹط±ظپط± ظپظ‚ط·
                if (!isWhitelistManager(ctx.s.userId, guild)) {
                    return res.status(403).json({
                        ok: false,
                        error: 'ًں”’ ط§ظ„ظˆط§ظٹطھ ظ„ظٹط³طھ ظ„ظ„ظ…ط§ظ„ظƒ ظپظ‚ط· (ط±ط§ط¹ظٹ ط§ظ„ط¨ظˆطھ ط£ظˆ ط±ط§ط¹ظٹ ط§ظ„ط³ظٹط±ظپط±).'
                    });
                }

                if (data.mode === 'add' && data.userId) {
                    const id = String(data.userId).trim();
                    if (/^\d{15,21}$/.test(id) && !settings.whitelist.includes(id)) {
                        settings.whitelist.push(id);
                    }
                } else if (data.mode === 'remove' && data.userId) {
                    settings.whitelist = settings.whitelist.filter(id => id !== String(data.userId));
                }
            }

            else if (section === 'tickets') {
                await tickets.configureFromDashboard(settings, data, guild);
            }

            else {
                return res.status(400).json({ ok: false, error: 'ظ‚ط³ظ… ط؛ظٹط± ظ…ط¹ط±ظˆظپ.' });
            }

            await settings.save().catch(err => {
                throw err;
            });

            // طھط£ظƒط¯ ط£ظ† ط§ظ„ط­ظ…ط§ظٹط© طھظڈط·ط¨ظ‚ ظپظˆط±ط§ظ‹ ظپظٹ ط§ظ„ط¨ظˆطھ (طھط­ط¯ظٹط« ط§ظ„ظƒط§ط´)
            ensureProtections(settings);

            // ط³ط¬ظ„ ظ…ظ† ط¹ط¯ظ‘ظ„ ط§ظ„ظ‚ط³ظ… ظˆظ…طھظ‰
            logDashboard(guild.id, ctx.s.userId, 'طھط¹ط¯ظٹظ„ ط¥ط¹ط¯ط§ط¯ط§طھ', section);

            res.json({ ok: true, settings: jsonSettings(settings) });
        } catch (error) {
            res.status(500).json({ ok: false, error: error.message });
        }
    });

    // ======================================================
    // ط§ظ„ط£ظˆط§ظ…ط± ط§ظ„ط¥ط¯ط§ط±ظٹط© ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯
    // ======================================================

    app.post('/api/server/:guildId/action', express.json(), async (req, res) => {
        const ctx = await requireGuild(req, res, hasSession(req)?.userId);
        if (!ctx) return;
        const { guild } = ctx;
        const actorId = ctx.s.userId;

        const { action, userId, reason, duration, channelId, roleId, amount, embed } = req.body || {};

        const safeReply = async (message, ok = true) => {
            if (ok) logDashboard(guild.id, actorId, 'ط¥ط¬ط±ط§ط، ط¥ط¯ط§ط±ظٹ', String(action));
            res.json({ ok, message });
        };

        try {
            // ========== BAN ==========
            if (action === 'ban') {
                if (userId === OWNER_ID) return safeReply('ظ„ط§ ظٹظ…ظƒظ† ط­ط¸ط± ظ…ط§ظ„ظƒ ط§ظ„ط¨ظˆطھ.', false);
                const target = await client.users.fetch(userId).catch(() => null);
                if (!target) return safeReply('ط§ظ„ظ…ط³طھط®ط¯ظ… ط؛ظٹط± ظ…ظˆط¬ظˆط¯.', false);
                await guild.members.ban(userId, { reason: reason || 'Ban ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯' });
                await sendLog(guild, 'moderation', 'ًں”¨ Ban', `<@${userId}> طھظ… ط­ط¸ط±ظ‡ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>.\nط§ظ„ط³ط¨ط¨: ${reason || 'ط¨ط¯ظˆظ† ط³ط¨ط¨'}`, 0xED4245);
                return safeReply(`âœ… طھظ… ط­ط¸ط± ${target.tag}.`);
            }

            // ========== UNBAN ==========
            if (action === 'unban') {
                await guild.bans.fetch(userId).catch(() => { throw new Error('ط§ظ„ظ…ط³طھط®ط¯ظ… ظ„ظٹط³ ظ…ط­ط¸ظˆط±ط§ظ‹.'); });
                await guild.bans.remove(userId, `Unban ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`);
                await sendLog(guild, 'moderation', 'ًں”“ Unban', `<@${userId}> طھظ… ظپظƒ ط­ط¸ط±ظ‡ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`, 0x57F287);
                return safeReply('âœ… طھظ… ظپظƒ ط§ظ„ط­ط¸ط±.');
            }

            // ========== KICK ==========
            if (action === 'kick') {
                const member = await getUserGuildMember(guild, userId);
                if (!member) return safeReply('ط§ظ„ط¹ط¶ظˆ ط؛ظٹط± ظ…ظˆط¬ظˆط¯ ط¨ط§ظ„ط³ظٹط±ظپط±.', false);
                if (member.id === OWNER_ID) return safeReply('ظ„ط§ ظٹظ…ظƒظ† ط·ط±ط¯ ظ…ط§ظ„ظƒ ط§ظ„ط¨ظˆطھ.', false);
                if (!member.kickable) return safeReply('ظ„ط§ ط£ط³طھط·ظٹط¹ ط·ط±ط¯ ظ‡ط°ط§ ط§ظ„ط¹ط¶ظˆ (طھط±طھظٹط¨ ط§ظ„ط±طھط¨).', false);
                await member.kick(reason || 'Kick ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯');
                await sendLog(guild, 'moderation', 'ًں‘¢ Kick', `<@${userId}> ط·ظڈط±ط¯ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>.\nط§ظ„ط³ط¨ط¨: ${reason || 'ط¨ط¯ظˆظ† ط³ط¨ط¨'}`, 0xED4245);
                return safeReply('âœ… طھظ… ط§ظ„ط·ط±ط¯.');
            }

            // ========== TIMEOUT ==========
            if (action === 'timeout') {
                const member = await getUserGuildMember(guild, userId);
                if (!member) return safeReply('ط§ظ„ط¹ط¶ظˆ ط؛ظٹط± ظ…ظˆط¬ظˆط¯.', false);
                const match = String(duration || '').match(/^(\d+)(s|m|h|d)$/i);
                if (!match) return safeReply('ط§ظ„ظ…ط¯ط© ط؛ظٹط± طµط§ظ„ط­ط©طŒ ظ…ط«ط§ظ„: 10m', false);
                const mul = { s: 1000, m: 60000, h: 3600000, d: 86400000 };
                const ms = Number(match[1]) * mul[match[2].toLowerCase()];
                if (ms > 28 * 86400000) return safeReply('ط£ظ‚طµظ‰ ظ…ط¯ط© 28 ظٹظˆظ….', false);
                if (!member.moderatable) return safeReply('ظ„ط§ ط£ط³طھط·ظٹط¹ ط¥ط³ظƒط§طھ ظ‡ط°ط§ ط§ظ„ط¹ط¶ظˆ.', false);
                await member.timeout(ms, `Timeout ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`);
                await sendLog(guild, 'moderation', 'âڈ±ï¸ڈ Timeout', `<@${userId}> ط­طµظ„ ط¹ظ„ظ‰ Timeout (${duration}) ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`, 0xFEE75C);
                return safeReply(`âœ… طھظ… ط¥ط³ظƒط§طھ ط§ظ„ط¹ط¶ظˆ ظ„ظ…ط¯ط© ${duration}.`);
            }

            // ========== UNTIMEOUT ==========
            if (action === 'untimeout') {
                const member = await getUserGuildMember(guild, userId);
                if (!member) return safeReply('ط§ظ„ط¹ط¶ظˆ ط؛ظٹط± ظ…ظˆط¬ظˆط¯.', false);
                await member.timeout(null, `Untimeout ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`);
                return safeReply('âœ… طھظ… ط¥ط²ط§ظ„ط© ط§ظ„ط¥ط³ظƒط§طھ.');
            }

            // ========== JAIL ==========
            if (action === 'jail') {
                const member = await getUserGuildMember(guild, userId);
                if (!member) return safeReply('ط§ظ„ط¹ط¶ظˆ ط؛ظٹط± ظ…ظˆط¬ظˆط¯.', false);
                if (member.id === OWNER_ID) return safeReply('ظ„ط§ ظٹظ…ظƒظ† ط³ط¬ظ† ظ…ط§ظ„ظƒ ط§ظ„ط¨ظˆطھ.', false);
                await jailMember(member);
                await sendLog(guild, 'moderation', 'ًں”’ Jail', `<@${userId}> ط³ظڈط¬ظ† ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`, 0xFFAA00);
                return safeReply('âœ… طھظ… ط³ط¬ظ† ط§ظ„ط¹ط¶ظˆ.');
            }

            // ========== UNJAIL ==========
            if (action === 'unjail') {
                const member = await getUserGuildMember(guild, userId);
                if (!member) return safeReply('ط§ظ„ط¹ط¶ظˆ ط؛ظٹط± ظ…ظˆط¬ظˆط¯.', false);
                const ok = await unjailMember(member);
                if (!ok) return safeReply('ظ‡ط°ط§ ط§ظ„ط¹ط¶ظˆ ظ„ظٹط³ ظ…ط³ط¬ظˆظ†ط§ظ‹.', false);
                await sendLog(guild, 'moderation', 'ًں”“ Unjail', `<@${userId}> ظپظڈظƒ ط³ط¬ظ†ظ‡ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`, 0x57F287);
                return safeReply('âœ… طھظ… ظپظƒ ط§ظ„ط³ط¬ظ†.');
            }

            // ========== PURGE ==========
            if (action === 'purge') {
                const amount = Number(amount) || 0;
                if (amount < 1 || amount > 100) return safeReply('ط§ظ„ط¹ط¯ط¯ ظ…ظ† 1 ط¥ظ„ظ‰ 100.', false);
                const channel = guild.channels.cache.get(channelId) || null;
                const textChannel = channel || guild.channels.cache.filter(c => c.isTextBased()).first();
                if (!textChannel) return safeReply('ظ„ط§ طھظˆط¬ط¯ ظ‚ظ†ط§ط© ظ„ط­ط°ظپ ط§ظ„ط±ط³ط§ط¦ظ„.', false);
                const deleted = await textChannel.bulkDelete(amount, true);
                await sendLog(guild, 'moderation', 'ًں—‘ï¸ڈ Purge', `ط­ظڈط°ظپطھ **${deleted.size}** ط±ط³ط§ظ„ط© ظپظٹ ${textChannel} ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯`, 0x57F287);
                return safeReply(`âœ… طھظ… ط­ط°ظپ ${deleted.size} ط±ط³ط§ظ„ط©.`);
            }

            // ========== LOCK ==========
            if (action === 'lock') {
                const channel = guild.channels.cache.get(channelId);
                if (!channel || !channel.isTextBased()) return safeReply('ط§ظ„ظ‚ظ†ط§ط© ط؛ظٹط± ظ…ظˆط¬ظˆط¯ط©.', false);
                await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: false });
                await sendLog(guild, 'moderation', 'ًں”’ Lock', `${channel} ظ‚ظڈظپظ„ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`, 0xED4245);
                return safeReply('âœ… طھظ… ظ‚ظپظ„ ط§ظ„ظ‚ظ†ط§ط©.');
            }

            // ========== UNLOCK ==========
            if (action === 'unlock') {
                const channel = guild.channels.cache.get(channelId);
                if (!channel || !channel.isTextBased()) return safeReply('ط§ظ„ظ‚ظ†ط§ط© ط؛ظٹط± ظ…ظˆط¬ظˆط¯ط©.', false);
                await channel.permissionOverwrites.edit(guild.roles.everyone, { SendMessages: null });
                await sendLog(guild, 'moderation', 'ًں”“ Unlock', `${channel} ظپظڈطھط­ ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ط¨ظˆط§ط³ط·ط© <@${actorId}>`, 0x57F287);
                return safeReply('âœ… طھظ… ظپطھط­ ط§ظ„ظ‚ظ†ط§ط©.');
            }

            // ========== ROLE ADD ==========
            if (action === 'role-add') {
                const member = await getUserGuildMember(guild, userId);
                const role = guild.roles.cache.get(roleId);
                if (!member) return safeReply('ط§ظ„ط¹ط¶ظˆ ط؛ظٹط± ظ…ظˆط¬ظˆط¯.', false);
                if (!role) return safeReply('ط§ظ„ط±طھط¨ط© ط؛ظٹط± ظ…ظˆط¬ظˆط¯ط©.', false);
                if (!role.editable) return safeReply('ظ„ط§ ط£ط³طھط·ظٹط¹ ط¥ط¹ط·ط§ط، ظ‡ط°ظ‡ ط§ظ„ط±طھط¨ط©.', false);
                await member.roles.add(role, `Role add ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯`);
                return safeReply(`âœ… طھظ… ط¥ط¹ط·ط§ط، ${role.name} ظ„ظ„ط¹ط¶ظˆ.`);
            }

            // ========== ROLE REMOVE ==========
            if (action === 'role-remove') {
                const member = await getUserGuildMember(guild, userId);
                const role = guild.roles.cache.get(roleId);
                if (!member) return safeReply('ط§ظ„ط¹ط¶ظˆ ط؛ظٹط± ظ…ظˆط¬ظˆط¯.', false);
                if (!role) return safeReply('ط§ظ„ط±طھط¨ط© ط؛ظٹط± ظ…ظˆط¬ظˆط¯ط©.', false);
                if (!role.editable) return safeReply('ظ„ط§ ط£ط³طھط·ظٹط¹ ط¥ط²ط§ظ„ط© ظ‡ط°ظ‡ ط§ظ„ط±طھط¨ط©.', false);
                await member.roles.remove(role, `Role remove ظ…ظ† ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯`);
                return safeReply(`âœ… طھظ… ط¥ط²ط§ظ„ط© ${role.name} ظ…ظ† ط§ظ„ط¹ط¶ظˆ.`);
            }

            // ========== EMBED ==========
            if (action === 'embed') {
                const channel = guild.channels.cache.get(embed?.channelId);
                const target = channel && channel.isTextBased() ? channel : (
                    interactionChannel(guild, embed?.channelId)
                );
                if (!target) return safeReply('ط§ظ„ظ‚ظ†ط§ط© ط؛ظٹط± ظ…ظˆط¬ظˆط¯ط© ط£ظˆ ط؛ظٹط± ظƒطھط§ط¨ظٹط©.', false);

                const e = new EmbedBuilder()
                    .setDescription(embed?.description || '')
                    .setColor(embed?.color ? Number(embed.color.replace('#', '0x')) : 0x5865F2);
                if (embed?.title) e.setTitle(String(embed.title));
                if (embed?.footer) e.setFooter({ text: String(embed.footer) });
                if (embed?.image) e.setImage(String(embed.image));
                if (embed?.thumbnail) e.setThumbnail(String(embed.thumbnail));
                if (embed?.url) e.setURL(String(embed.url));

                await target.send({ embeds: [e] });
                return safeReply('âœ… طھظ… ط¥ط±ط³ط§ظ„ ط§ظ„ط¥ظٹظ…ط¨ط¯.');
            }

            res.status(400).json({ ok: false, error: 'ط¥ط¬ط±ط§ط، ط؛ظٹط± ظ…ط¹ط±ظˆظپ.' });
        } catch (error) {
            res.status(500).json({ ok: false, error: error.message });
        }
    });

    function interactionChannel(guild, channelId) {
        return guild.channels.cache.get(channelId) || null;
    }

    // ======================================================
    // ط§ظ„طµظٹط؛ط© ط§ظ„ط£ط®ظٹط±ط©: ظƒظ„ ط§ظ„ط³ظٹط±ظپط±ط§طھ ط§ظ„ظ…ط³ط¬ظ„ط© ظپظٹ ط§ظ„ظ‚ط§ط¹ط¯ط© (ط¯ط§ط®ظ„ظٹ)
    // ======================================================

    app.get('/api/server/:guildId/logout', (req, res) => {
        const s = hasSession(req);
        if (s) sessions.delete(s.token);
        res.setHeader('Set-Cookie', sessionCookie(req, '', 0));
        res.redirect('/');
    });

    // ======================================================
    // طھط´ط®ظٹطµ طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ â€” ظ†ط·ط¨ط¹ظ‡ ط¨ط§ظ„ظƒظˆظ†ط³ظˆظ„ ظ…ط±ط© ظˆط§ط­ط¯ط© ط¹ط´ط§ظ†
    // ظ„ظˆ ظ†ط³ظٹ CLIENT_SECRET ط¨ط§ظ„ظ…ط´ظƒظ„ط© طھط·ظ„ط¹ ظˆط§ط¶ط­ط© ط¨ط§ظ„ logarط²
    // ======================================================
    let authReportDone = false;

    function reportAuthConfig() {
        if (authReportDone) return;
        if (oauthReady()) {
            authReportDone = true;
            console.log(
                'ًں”گ [DASHBOARD] طھط³ط¬ظٹظ„ ط§ظ„ط¯ط®ظˆظ„ ط¬ط§ظ‡ط² â€” CLIENT_ID: ' +
                oauthClientId() + ' (ط§ظ„ظ…طµط¯ط±: ' + oauthClientIdSource() + ')'
            );
            return;
        }

        // ط§ظ„ط¨ظˆطھ ظ…ظ…ظƒظ† ظ…ط§ ظٹظƒظˆظ† ط¯ط®ظ„ ط¯ظٹط³ظƒظˆط±ط¯ ط¨ط¹ط¯ â†’ ظ†ظ†طھط¸ط± ظˆظ†ط¹ط§ظˆط¯ ط§ظ„ظپط­طµ
        if (client?.user?.id || client?.isReady?.()) {
            authReportDone = true;
            console.warn(
                '\n==============================================\n' +
                '  âڑ ï¸ڈ  طھط³ط¬ظٹظ„ ط¯ط®ظˆظ„ ط§ظ„ط¯ط§ط´ط¨ظˆط±ط¯ ظ…ظˆ ظ…ظپط¹ظ‘ظ„\n' +
                '==============================================\n' +
                '  ط§ظ„ظ†ط§ظ‚طµ: ' + (oauthMissing().join(' + ') || 'طں') + '\n' +
                '  ' + oauthHint() + '\n'
            );
        }
    }

    reportAuthConfig();
    setTimeout(reportAuthConfig, 5000).unref?.();
    setTimeout(reportAuthConfig, 20000).unref?.();

    // ظ†ط±ط¬ظ‘ط¹ ط¨ط¹ط¶ ط§ظ„ط¯ظˆط§ظ„ ط§ظ„ط¯ط§ط®ظ„ظٹط© â€” index.js ظ…ط§ ظٹط­طھط§ط¬ظ‡ط§طŒ
    // ط¨ط³ طھط®طھظ„ظپ ط§ظ„ظ€ tests طھظ‚ط¯ط± طھظپط­طµظ‡ط§ ظ„ط­ط§ظ„ظ‡ط§.
    return { oauthReady, oauthMissing, oauthHint, isBotOwner, botInside, mergeUserServers };
};

function searchGuildMembers(guild, query) {
    try {
        const cache = [...guild.members.cache.values()];

        if (!cache.length) return [];

        if (query) {
            return cache.filter(m =>
                m.user.id === query ||
                m.user.username.toLowerCase().includes(query) ||
                (m.nickname || '').toLowerCase().includes(query) ||
                m.user.tag.toLowerCase().includes(query)
            );
        }

        return cache.slice(0, 100);
    } catch {
        return [];
    }
}

