const fs = require('node:fs');
const { EmbedBuilder } = require('discord.js');
const axios = require('axios');

const pdo = require('../functions/pdo');
const { getCountries } = require('../functions/getters');
const { images } = require('../../data/utils.json');
const { keys } = require('../../data/config.json');

async function getRarity(code) {
    try {
        const url = new URL(`/rarity/${encodeURIComponent(code)}`, keys.WEB_SERVER_URL).toString();
        const { data } = await axios.get(url, { timeout: 5000 });
        return data?.rarity ? String(data.rarity).toLowerCase() : null;
    } catch {
        return null;
    }
}

async function mapWithConcurrency(items, limit, fn) {
    const results = new Array(items.length);
    let idx = 0;
    async function worker() {
        while (idx < items.length) {
            const current = idx++;
            results[current] = await fn(items[current], current);
        }
    }
    const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
    await Promise.all(workers);
    return results;
}

const LB_TYPES = {
    lb_completion: {
        query: 'leaderboard_unique.sql',
        footer: 'Completion Leaderboard',
        value: (u, total) => `**${Math.floor(u.count * 100 / total)}**% *(${u.count}/${total})*`
    },
    lb_collection: {
        query: 'leaderboard_all.sql',
        footer: 'Collector Leaderboard',
        value: u => `**${u.count}** flags caught`
    },
    lb_quick_draw: {
        query: 'leaderboard_quick.sql',
        footer: 'Speed Leaderboard',
        value: u => `**${Math.floor(u.avg)}** min`
    },
    lb_legendary: {
        footer: 'Legendary Leaderboard',
        value: u => `**${u.count}** legendary flags`,
        legendary: true
    }
};

async function isMember(guild, id) {
    if (guild.members.cache.has(id)) return true;
    try {
        await guild.members.fetch(id); // requête REST, pas de gateway
        return true;
    } catch {
        return false;
    }
}

async function buildLegendaryLeaderboard() {
    const rows = await pdo.query(`
        select owner, code, count(*)::int as cnt
        from countrydex._in_countrydex
        group by owner, code
    `);

    const uniqueCodes = [...new Set(rows.rows.map(r => r.code))];
    const rarityEntries = await mapWithConcurrency(uniqueCodes, 10, async (code) => [code, await getRarity(code)]);
    const rarityByCode = new Map(rarityEntries);

    const totals = new Map();
    for (const row of rows.rows) {
        if (rarityByCode.get(row.code) !== 'legendary') continue;
        const owner = String(row.owner);
        totals.set(owner, (totals.get(owner) || 0) + row.cnt);
    }

    return [...totals.entries()]
        .map(([owner, count]) => ({ owner, count }))
        .sort((a, b) => b.count - a.count);
}

async function buildLeaderboardEmbed(client, guild, type, scope) {
    const config = LB_TYPES[type];
    const countries = await getCountries();
    const leaderboard = config.legendary
        ? { rows: await buildLegendaryLeaderboard() }
        : await pdo.query(fs.readFileSync(`data/queries/${config.query}`, 'utf-8'));

    const top = [];
    for (const row of leaderboard.rows) {
        if (top.length >= 10) break;
        if (scope === 'local' && guild && !(await isMember(guild, String(row.owner)))) continue;
        top.push(row);
    }

    const scopeLabel = scope === 'local' ? 'Local Leaderboard' : 'Global Leaderboard';

    const embed = new EmbedBuilder()
        .setColor('Blurple')
        .setAuthor({ iconURL: `${images.PODIUM}`, name: scopeLabel })
        .setFooter({ text: config.footer });

    const medals = ['🏆', '🥈', '🥉'];
    for (const [i, userInfos] of top.entries()) {
        const user = await client.users.fetch(userInfos.owner);
        embed.addFields({
            name: `${medals[i] ?? '#' + (i + 1)} ${user.username}`,
            value: config.value(userInfos, countries.rowCount)
        });
    }
    if (!top.length) embed.setDescription('Aucun joueur.');

    return embed;
}

module.exports = { LB_TYPES, buildLeaderboardEmbed };