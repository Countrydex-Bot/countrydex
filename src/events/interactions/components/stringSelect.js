const fs = require('node:fs');
const { EmbedBuilder } = require('discord.js');
const vibrant = require('node-vibrant');
const axios = require('axios');

const { pdo, getFirstCaught, getLastCaught, getCaught, getUserLanguage, adlog } = require('../../../functions/import');

const { images, colors } = require('../../../../data/utils.json');
const { keys } = require('../../../../data/config.json');

const RARITY_LABELS = {
    common: { en: 'Common', fr: 'Commun' },
    rare: { en: 'Rare', fr: 'Rare' },
    epic: { en: 'Epic', fr: 'Épique' },
    legendary: { en: 'Legendary', fr: 'Légendaire' },
};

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

module.exports = {
    async execute(interaction, client) {
        await interaction.deferUpdate();

        const lang = await getUserLanguage(interaction.user.id);
        
        const selected = interaction.values[0];
        const user = interaction.customId.split('_')[1] || interaction.user.id;

        const dex = await pdo.query(fs.readFileSync('data/queries/dex_countries.sql', 'utf-8'), [user]);
    
        if (!dex.rows) return interaction.followUp({ content: 'Dex data not found.', ephemeral: true });
    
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