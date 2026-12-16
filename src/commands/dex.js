const {
    SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ButtonBuilder, ButtonStyle
} = require('discord.js');
const fs = require('node:fs');
const axios = require('axios');

const { pdo, getCountries, getUserLanguage } = require('../functions/import');

const { images } = require('../../data/utils.json');
const { keys } = require('../../data/config.json');

const RARITY_LABELS = {
    common: { en: 'Common', fr: 'Commun' },
    rare: { en: 'Rare', fr: 'Rare' },
    epic: { en: 'Epic', fr: 'Épique' },
    legendary: { en: 'Legendary', fr: 'Légendaire' },
};

const RARITY_ORDER = ['legendary', 'epic', 'rare', 'common'];
const OVERVIEW_VALUE = '__overview__';
const ITEMS_PER_PAGE = 24; // 1 slot reserved for the overview option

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

function overviewOption(lang) {
    return new StringSelectMenuOptionBuilder()
        .setLabel(lang === 'fr' ? '📊 Vue d\'ensemble' : '📊 Overview')
        .setDescription(lang === 'fr' ? 'Revenir aux stats globales du dex' : 'Show global dex stats again')
        .setValue(OVERVIEW_VALUE);
}

module.exports = {
    data: new SlashCommandBuilder()
        .setName('dex')
        .setDescription('Display the content of your Countrydex'),
    async execute(interaction) {
        const countries = await getCountries();
        const dex = await pdo.query(fs.readFileSync('data/queries/dex_countries.sql', 'utf-8'), [interaction.user.id]);

        let page = 0;

        if (dex.rowCount == 0) return interaction.reply({ embeds: [new EmbedBuilder()
            .setAuthor({
                name: `${interaction.user.tag}'s Countrydex`,
                iconURL: images.DEX,
            })
            .addFields({
                name: 'Collection',
                value: `**0**/${countries.rowCount} (0%)`
            })
            .setDescription('You didn\'t catch any flag')
        ] })

        let uniq = await pdo.query(fs.readFileSync('data/queries/dex_countries_uniq_sorted.sql', 'utf-8'), [interaction.user.id]);

        const langRow = await getUserLanguage(interaction.user.id);
        const lang = langRow?.language === 'fr' ? 'fr' : 'en';

        uniq.rows.sort((a, b) => {
            const nameA = lang === 'fr' ? a.name_fr : a.name_en;
            const nameB = lang === 'fr' ? b.name_fr : b.name_en;
            return nameA.localeCompare(nameB);
        });

        const [firstCaughtRes, lastCaughtRes, allRarities] = await Promise.all([
            pdo.query(fs.readFileSync('data/queries/dex_first_caught.sql', 'utf-8'), [interaction.user.id]),
            pdo.query(fs.readFileSync('data/queries/dex_last_caught.sql', 'utf-8'), [interaction.user.id]),
            Promise.all(uniq.rows.map(f => getRarity(f.code))),
        ]);

        const firstCaught = firstCaughtRes.rows[0];
        const lastCaught = lastCaughtRes.rows[0];

        const rarityCounts = { common: 0, rare: 0, epic: 0, legendary: 0, unknown: 0 };
        for (const rarity of allRarities) {
            if (rarity && Object.prototype.hasOwnProperty.call(rarityCounts, rarity)) {
                rarityCounts[rarity]++;
            } else {
                rarityCounts.unknown++;
            }
        }

        const totalCaught = dex.rowCount;
        const uniqueCaught = uniq.rows.length;
        const totalCountries = countries.rowCount;
        const percent = Math.round((uniqueCaught / totalCountries) * 100);

        const rarityLines = RARITY_ORDER
            .filter(r => rarityCounts[r] > 0)
            .map(r => `${formatRarity(r, lang)} : **${rarityCounts[r]}**`);
        if (rarityCounts.unknown > 0) {
            rarityLines.push(`${formatRarity(null, lang)} : **${rarityCounts.unknown}**`);
        }
        const rarityValue = rarityLines.length > 0 ? rarityLines.join('\n') : (lang === 'fr' ? 'Aucune donnée' : 'No data');

        const pages = Math.ceil(uniq.rows.length / ITEMS_PER_PAGE);

        const embed = new EmbedBuilder()
            .setAuthor({
                name: `${interaction.user.tag}'s Countrydex`,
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

        const pageItems = uniq.rows.slice(0, ITEMS_PER_PAGE);
        const pageRarities = allRarities.slice(0, ITEMS_PER_PAGE);

        let rows = [overviewOption(lang)];
        for (let i = 0; i < pageItems.length; i++) {
            const f = pageItems[i];
            const rarity = formatRarity(pageRarities[i], lang);
            const rarityLabel = lang === 'fr' ? 'Rareté' : 'Rarity';
            rows.push(new StringSelectMenuOptionBuilder()
                .setLabel(`[${f.code}] ${lang === 'fr' ? f.name_fr : f.name_en}`)
                .setDescription(`${rarityLabel} : ${rarity}`)
                .setValue(`${f.code}`)
            )
        }

        const selectionMenu = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
            .setCustomId(`dex_${interaction.user.id}_${page}`)
            .setPlaceholder(lang === 'fr' ? 'Stats globales ou choisir un drapeau' : 'Global stats or pick a flag')
            .addOptions(rows)
        )
        
        const components = [selectionMenu];

        if (pages > 1) {
            embed.setFooter({ text: `Page ${page + 1}/${pages}` });

            const navigationRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`dex_prev_${interaction.user.id}_${page}`)
                    .setLabel('◀ Previous')
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(true),
                new ButtonBuilder()
                    .setCustomId(`dex_next_${interaction.user.id}_${page}`)
                    .setLabel('Next ▶')
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(false)
            )

            components.push(navigationRow);
        }

        await interaction.reply({ embeds: [embed], components: components });
    }
}