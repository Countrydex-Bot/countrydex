const fs = require('node:fs');
const { 
    EmbedBuilder, ModalBuilder, ActionRowBuilder, ButtonBuilder, StringSelectMenuBuilder, StringSelectMenuOptionBuilder, ButtonStyle, TextInputBuilder, TextInputStyle
} = require('discord.js');
const axios = require('axios');
const { pdo, getCountries, getUserLanguage, LB_TYPES, buildLeaderboardEmbed } = require('../../../functions/import');
const { keys } = require('../../../../data/config.json');

const RARITY_LABELS = {
    common: { en: 'Common', fr: 'Commun' },
    rare: { en: 'Rare', fr: 'Rare' },
    epic: { en: 'Epic', fr: 'Épique' },
    legendary: { en: 'Legendary', fr: 'Légendaire' },
};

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

function overviewOption(lang) {
    return new StringSelectMenuOptionBuilder()
        .setLabel(lang === 'fr' ? '📊 Vue d\'ensemble' : '📊 Overview')
        .setDescription(lang === 'fr' ? 'Revenir aux stats globales du dex' : 'Show global dex stats again')
        .setValue(OVERVIEW_VALUE);
}

async function buildDexOptions(flags, lang) {
    const rarities = await Promise.all(flags.map(f => getRarity(f.code)));
    const rarityLabel = lang === 'fr' ? 'Rareté' : 'Rarity';
    const options = [overviewOption(lang)];
    for (let i = 0; i < flags.length; i++) {
        const f = flags[i];
        options.push(new StringSelectMenuOptionBuilder()
            .setLabel(`[${f.code}] ${lang === 'fr' ? f.name_fr : f.name_en}`)
            .setDescription(`${rarityLabel} : ${formatRarity(rarities[i], lang)}`)
            .setValue(`${f.code}`));
    }
    return options;
}

module.exports = {
    async execute(interaction, client) {
        const countries = await getCountries();
        let uniq = await pdo.query(fs.readFileSync('data/queries/dex_countries_uniq_sorted.sql', 'utf-8'), [interaction.user.id]);
        const langRow = await getUserLanguage(interaction.user.id);
        const lang = langRow?.language === 'fr' ? 'fr' : 'en';

        uniq.rows.sort((a, b) => {
            const nameA = lang === 'fr' ? a.name_fr : a.name_en;
            const nameB = lang === 'fr' ? b.name_fr : b.name_en;
            return nameA.localeCompare(nameB);
        });

        // GUESS
        if (interaction.customId == 'guess_button') {
            const modal = new ModalBuilder()
                .setCustomId('guess_modal')
                .setTitle('Guess the Country')
                .addComponents(new ActionRowBuilder().addComponents(new TextInputBuilder()
                    .setCustomId('guess_input')
                    .setLabel('Guess')
                    .setStyle(TextInputStyle.Short)
                    .setMinLength(2)
                    .setMaxLength(32)
                    .setPlaceholder('Name or code (ex: "France" or "fr")')
                    .setRequired(true)
                ))
            await interaction.showModal(modal)
        }

        // DEX PREVIOUS
        if (interaction.customId.startsWith('dex_prev')) {
            let data = interaction.customId.split('_');
            let page = parseInt(data[3]) - 1;

            const pages = Math.ceil(uniq.rowCount / ITEMS_PER_PAGE);
            uniq = uniq.rows.slice(page * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE + ITEMS_PER_PAGE);

            const navigationRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`dex_prev_${interaction.user.id}_${page}`)
                    .setLabel('◀ Previous')
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(page == 0),
                new ButtonBuilder()
                    .setCustomId(`dex_next_${interaction.user.id}_${page}`)
                    .setLabel('Next ▶')
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(false)
            )

            const rows = await buildDexOptions(uniq, lang);
                        
            const selectionMenu = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId(`dex_${interaction.user.id}_${page}`)
                .setPlaceholder(lang === 'fr' ? 'Stats globales ou choisir un drapeau' : 'Global stats or pick a flag')
                .addOptions(rows)
            )

            let embed = EmbedBuilder.from(interaction.message.embeds[0]);
            embed.setFooter({ text: `Page ${page + 1}/${pages}` });

            await interaction.update({ embeds: [embed], components: [selectionMenu, navigationRow]});
        }

        // DEX NEXT
        if (interaction.customId.startsWith('dex_next')) {
            let data = interaction.customId.split('_');
            let page = parseInt(data[3]) + 1;

            const pages = Math.ceil(uniq.rowCount / ITEMS_PER_PAGE);
            uniq = uniq.rows.slice(page * ITEMS_PER_PAGE, page * ITEMS_PER_PAGE + ITEMS_PER_PAGE);

            const navigationRow = new ActionRowBuilder().addComponents(
                new ButtonBuilder()
                    .setCustomId(`dex_prev_${interaction.user.id}_${page}`)
                    .setLabel('◀ Previous')
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(false),
                new ButtonBuilder()
                    .setCustomId(`dex_next_${interaction.user.id}_${page}`)
                    .setLabel('Next ▶')
                    .setStyle(ButtonStyle.Primary)
                    .setDisabled(page >= pages - 1)
            )

            const rows = await buildDexOptions(uniq, lang);
                        
            const selectionMenu = new ActionRowBuilder().addComponents(new StringSelectMenuBuilder()
                .setCustomId(`dex_${interaction.user.id}_${page}`)
                .setPlaceholder(lang === 'fr' ? 'Stats globales ou choisir un drapeau' : 'Global stats or pick a flag')
                .addOptions(rows)
            )

            let embed = EmbedBuilder.from(interaction.message.embeds[0]);
            embed.setFooter({ text: `Page ${page + 1}/${pages}` });

            await interaction.update({ embeds: [embed], components: [selectionMenu, navigationRow]});
        }

        // LEADERBOARDS
        const isScopeBtn = id => id.startsWith('lb_scope_');
        if (interaction.customId in LB_TYPES || isScopeBtn(interaction.customId)) {
            await interaction.deferUpdate();

            try {
                const buttons = interaction.message.components.flatMap(r => r.components);

                const switchTarget = buttons.find(b => isScopeBtn(b.customId)).customId.replace('lb_scope_', '');
                const currentScope = switchTarget === 'global' ? 'local' : 'global';

                const type = interaction.customId in LB_TYPES
                    ? interaction.customId
                    : buttons.find(b => b.disabled && b.customId in LB_TYPES)?.customId ?? 'lb_completion';
                const scope = isScopeBtn(interaction.customId) ? switchTarget : currentScope;

                const embed = await buildLeaderboardEmbed(client, interaction.guild, type, scope);

                const nextScope = scope === 'global' ? 'local' : 'global';
                const components = interaction.message.components.map(row =>
                    new ActionRowBuilder().addComponents(row.components.map(b => {
                        const btn = ButtonBuilder.from(b);
                        if (isScopeBtn(b.customId)) {
                            return btn.setCustomId(`lb_scope_${nextScope}`).setLabel(`Switch to ${nextScope}`);
                        }
                        const active = b.customId === type;
                        return btn.setDisabled(active).setStyle(active ? ButtonStyle.Secondary : ButtonStyle.Primary);
                    }))
                );

                await interaction.editReply({ embeds: [embed], components });
            } catch (e) {
                console.error(e);
            }
        }
    }
}