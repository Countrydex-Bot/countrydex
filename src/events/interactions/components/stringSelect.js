const fs = require('node:fs');
const { EmbedBuilder } = require('discord.js');
const vibrant = require('node-vibrant');
const axios = require('axios');

const { pdo, getFirstCaught, getLastCaught, getCaught, getUserLanguage, adlog, getCountries } = require('../../../functions/import');

const { images, colors } = require('../../../../data/utils.json');
const { keys } = require('../../../../data/config.json');

const RARITY_LABELS = {
    common: { en: 'Common', fr: 'Commun' },
    rare: { en: 'Rare', fr: 'Rare' },
    epic: { en: 'Epic', fr: 'Épique' },
    legendary: { en: 'Legendary', fr: 'Légendaire' },
};
const RARITY_ORDER = ['legendary', 'epic', 'rare', 'common'];
const OVERVIEW_VALUE = '__overview__';

async function getRarity(code) {
    try {
        const url = new URL(`/rarity/${encodeURIComponent(code)}`, keys.WEB_SERVER_URL).toString();
        const { data } = await axios.get(url, { timeout: 5000 });
        return data?.rarity ? String(data.rarity).toLowerCase() : null;
    } catch {
        return null;
    }
}

function formatRarity(rarity, lang) {
    if (!rarity) return lang === 'fr' ? 'Inconnue' : 'Unknown';
    const labels = RARITY_LABELS[rarity];
    if (labels) return labels[lang] || labels.en;
    return rarity.charAt(0).toUpperCase() + rarity.slice(1).toLowerCase();
}

function formatFlagName(flag, lang) {
    return lang === 'fr' ? flag.name_fr : flag.name_en;
}

module.exports = {
    async execute(interaction, client) {
        await interaction.deferUpdate();

        const lang = await getUserLanguage(interaction.user.id);
        const selected = interaction.values[0];
        const user = interaction.customId.split('_')[1] || interaction.user.id;
        const l = lang?.language === 'fr' ? 'fr' : 'en';

        const dex = await pdo.query(fs.readFileSync('data/queries/dex_countries.sql', 'utf-8'), [user]);
        if (!dex.rows) return interaction.followUp({ content: 'Dex data not found.', ephemeral: true });

        if (selected === OVERVIEW_VALUE) {
            const [countries, uniqRes, firstCaughtRes, lastCaughtRes] = await Promise.all([
                getCountries(),
                pdo.query(fs.readFileSync('data/queries/dex_countries_uniq_sorted.sql', 'utf-8'), [user]),
                pdo.query(fs.readFileSync('data/queries/dex_first_caught.sql', 'utf-8'), [user]),
                pdo.query(fs.readFileSync('data/queries/dex_last_caught.sql', 'utf-8'), [user]),
            ]);

            const uniq = uniqRes.rows || [];
            const allRarities = await Promise.all(uniq.map(f => getRarity(f.code)));
            const rarityCounts = { common: 0, rare: 0, epic: 0, legendary: 0, unknown: 0 };
            for (const rarity of allRarities) {
                if (rarity && Object.prototype.hasOwnProperty.call(rarityCounts, rarity)) rarityCounts[rarity]++;
                else rarityCounts.unknown++;
            }

            const totalCaught = dex.rowCount;
            const uniqueCaught = uniq.length;
            const totalCountries = countries.rowCount;
            const percent = totalCountries ? Math.round((uniqueCaught / totalCountries) * 100) : 0;
            const rarityLines = RARITY_ORDER.filter(r => rarityCounts[r] > 0).map(r => `${formatRarity(r, l)}: **${rarityCounts[r]}**`);
            if (rarityCounts.unknown > 0) rarityLines.push(`${formatRarity(null, l)}: **${rarityCounts.unknown}**`);
            const rarityValue = rarityLines.length > 0 ? rarityLines.join('\n') : (l === 'fr' ? 'Aucune donnée' : 'No data');
            const firstCaught = firstCaughtRes.rows[0];
            const lastCaught = lastCaughtRes.rows[0];

            const owner = await client.users.fetch(user).catch(() => null);
            const embed = new EmbedBuilder()
                .setAuthor({
                    name: `${owner?.tag || 'User'}'s Countrydex`,
                    iconURL: images.DEX,
                })
                .addFields(
                    {
                        name: lang === 'fr' ? 'Completion' : 'Completion',
                        value: `**${uniqueCaught}**/${totalCountries} (${percent}%)`,
                        inline: true
                    },
                    {
                        name: lang === 'fr' ? 'Collectés' : 'Collected',
                        value: `**${totalCaught}**`,
                        inline: true
                    },
                    { name: '\u200b', value: '\u200b', inline: true },
                    {
                        name: lang === 'fr' ? 'Par rareté' : 'By rarity',
                        value: rarityValue,
                        inline: true
                    },{ name: '\u200b', value: '\u200b', inline: true },{ name: '\u200b', value: '\u200b', inline: true },
                    {
                        name: lang === 'fr' ? 'Premier' : 'First',
                        value: firstCaught
                            ? `**${formatFlagName(firstCaught, lang)}**\n<t:${Math.floor(parseInt(firstCaught.timestamp) / 1000)}:R>`
                            : `**${lang === 'fr' ? 'Aucun' : 'None'}**`,
                        inline: true
                    },
                    {
                        name: lang === 'fr' ? 'Dernier' : 'Last',
                        value: lastCaught
                            ? `**${formatFlagName(lastCaught, lang)}**\n<t:${Math.floor(parseInt(lastCaught.timestamp) / 1000)}:R>`
                            : `**${lang === 'fr' ? 'Aucun' : 'None'}**`,
                        inline: true
                    }
                );

            const existingFooter = interaction.message.embeds?.[0]?.footer?.text;
            if (existingFooter) embed.setFooter({ text: existingFooter });

            return interaction.message.edit({ embeds: [embed], components: interaction.message.components });
        }

        if (!dex.rows.find(flag => flag.code === selected)) {
            return interaction.followUp({ content: 'This flag is no longer in this dex.', ephemeral: true });
        }

        const lb = await pdo.query(fs.readFileSync('data/queries/flag_leaderboard.sql', 'utf-8'), [selected]);
        const rank = lb.rows.findIndex(entry => entry.owner === user) + 1;

        const country = await getCaught(interaction.user.id, selected);

        const firstCaught = await getFirstCaught(interaction.user.id, selected);
        const lastCaught = await getLastCaught(interaction.user.id, selected);

        const rarity = await getRarity(selected);
        const rarityText = formatRarity(rarity, lang.language === 'fr' ? 'fr' : 'en');
        const rarityKey = String(rarity || 'common').toUpperCase();
        const color = colors[rarityKey] || colors.DEFAULT;

        interaction.message.edit({ embeds: [new EmbedBuilder()
            .setAuthor({
                iconURL: `${images.GLOBE}`,
                name: `[${selected}] ${lang.language === 'fr' ? country.rows[0].name_fr : country.rows[0].name_en} (${rarityText})`
            })
            .setDescription(`${lang.language === 'fr' ? country.rows[0].desc_fr : country.rows[0].desc_en}`)
            .addFields([
                {
                    name: 'First time caught',
                    value: `<t:${Math.floor(parseInt(firstCaught.timestamp) / 1000)}:R>`,
                    inline: true
                }, {
                    name: 'Last time caught',
                    value: `<t:${Math.floor(parseInt(lastCaught.timestamp) / 1000)}:R>`,
                    inline: true
                }, { name: '\u200b', value: '\u200b', inline: true }, 
                {
                    name: 'Count',
                    value: `**${country.rowCount}**`,
                    inline: true
                }, {
                    name: 'Flag rank',
                    value: `#**${rank}**`,
                    inline: true
                }, { name: '\u200b', value: '\u200b', inline: true }
            ])
            .setColor(`${color}`)
            .setImage(`https://flagpedia.net/data/flags/w1160/${selected}.jpg`)
        ], components: interaction.message.components })
    }
}