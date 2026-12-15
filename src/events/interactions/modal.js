const {
    EmbedBuilder, ButtonBuilder, ButtonStyle, ActionRowBuilder, MessageFlags
} = require('discord.js');

const { adlog, neutralize, getSpawn, solve, addToCountrydex } = require('../../functions/import');
const { emojis, images, colors } = require('../../../data/utils.json');
const { keys } = require('../../../data/config.json');

module.exports = {
    async execute(interaction, client) {
        if (interaction.customId !== 'guess_modal') return;

        const answer = interaction.fields.getTextInputValue('guess_input');
        const spawn = await getSpawn(interaction.channel.id);
        const guess = neutralize(answer);

        const correct = [spawn.name_en, spawn.name_fr, spawn.code]
            .some(v => neutralize(v) === guess);

        if (!correct) {
            return interaction.reply({
                embeds: [new EmbedBuilder()
                    .setColor(colors.ERROR)
                    .setAuthor({ iconURL: `${images.ERROR}`, name: 'Failed' })
                    .setDescription(`**${answer}** isn't a correct guess`)
                ],
                flags: MessageFlags.Ephemeral
            });
        }

        await interaction.deferUpdate();

        const row = new ActionRowBuilder().addComponents(
            new ButtonBuilder()
                .setCustomId('disabled_guess_button')
                .setLabel('Guess')
                .setStyle(ButtonStyle.Secondary)
                .setDisabled(true)
                .setEmoji(`${emojis.MAG}`)
        );

        try {
            const msg = await interaction.channel.messages.fetch(spawn.message);
            const oldEmbed = msg.embeds?.[0];
            const rarityLabel = oldEmbed?.title || '';
            const raritySuffix = rarityLabel ? ` (${rarityLabel})` : '';
            const oldAttachment = msg.attachments.first();
            const oldImageUrl = oldEmbed?.image?.url;
            const imageUrl = (oldImageUrl && !oldImageUrl.startsWith('attachment://'))
                ? oldImageUrl
                : (oldAttachment?.url || new URL(`/flags/${spawn.code}.webp`, keys.WEB_SERVER_URL).toString());
            const color = oldEmbed?.color ?? colors.DEFAULT;

            const embed = new EmbedBuilder()
                .setTitle(`Found by ${interaction.member.user.username}`)
                .setDescription(`The flag was **${spawn.name_en}**${raritySuffix}`)
                .setImage(imageUrl)
                .setColor(color);

            await msg.edit({ embeds: [embed], components: [row], attachments: [] });
        } catch (err) {
            adlog('error', 'guess_modal', err.stack);
        }

        await solve(interaction.channel.id);
        await addToCountrydex(interaction.user.id, spawn.code);
    }
}