const { EmbedBuilder, ButtonBuilder, ActionRowBuilder, ButtonStyle, ActivityType, PermissionFlagsBits, AttachmentBuilder } = require('discord.js');
const axios = require('axios');

const {
    adlog, m, h, s, spawnTime, backupTime, getSpawn, newSpawn, backup, pdo,
    getSpawns
} = require('../functions/import');

const { emojis, colors } = require('../../data/utils.json');
const { keys, ids } = require('../../data/config.json');

module.exports = {
    name: 'clientReady',
    once: true,
    
    async execute(client) {
        adlog('log', 'discord', `Connected to ${client.user.tag}`);

        pdo.connect((err, client, done) => {
            if (err) {
                adlog('error', 'pgsql', err);
            } else {
                done();
                adlog('log', 'pgsql', 'Connected to database');
            }
        })
        
        setInterval(() => {
            const remainingTime = Math.round(spawnTime() / m(1));
            client.user.setPresence({
                activities: [{ name: `${remainingTime + 1} min`, type: ActivityType.Custom, state: `Spawning in ${remainingTime} min` }]
            });
        }, m(1));

        const chnl = client.channels.cache.find(gld => gld.id === ids.GUILD_CHANNEL);
        chnl.bulkDelete(99).then(() => {
            client.guilds.cache.forEach(guild => {
                chnl.send({ embeds: [new EmbedBuilder()
                    .setAuthor({
                        name: guild.name,
                        iconURL: guild.iconURL()
                    })
                    .addFields([
                        {
                            name: 'Members',
                            value: `${guild.members.cache.filter(mmbr => !mmbr.user.bot).size}`
                        }
                    ])
                    .setImage(guild.bannerURL())
                ] })
            })
        }).catch(error => adlog('error', 'discord', error))
        
        async function spawnCountry() {
            const spawnChannels = await getSpawns();

            spawnChannels.rows.forEach(async row => {
                const spawnId = row.channel;
                const spawnChnl = client.channels.cache.get(spawnId);
                if (!spawnChnl) return;
                const spawn = await getSpawn(spawnId);
                
                if (spawn != null && !spawn.solved) {
                    try {
                        await spawnChnl.messages.fetch(spawn.message).then(msg => {
                            try {
                                msg.delete();
                            } catch {}
                        })
                    } catch {}
                }
                
                try {
                    const { data } = await axios.get(keys.WEB_SERVER_URL);
                    const { flag, rarity } = data;
                    const code = flag.replace(/\.[^.]+$/, '');
                    const flagUrl = new URL(`/flags/${code}`, keys.WEB_SERVER_URL).toString();

                    const rarityLabel = String(rarity || 'common');
                    const rarityTitle = rarityLabel.charAt(0).toUpperCase() + rarityLabel.slice(1).toLowerCase();
                    const rarityKey = rarityLabel.toUpperCase();
                    const color = colors[rarityKey] || colors.DEFAULT;

                    const res = await fetch(flagUrl);
                    if (!res.ok) throw new Error(`Flag fetch failed: ${res.status} ${flagUrl}`);
                    const buffer = Buffer.from(await res.arrayBuffer());

                    const ext = flag.split('.').pop() || 'webp';
                    const randomName = Math.random().toString(36).substring(2, 8) + '.' + ext;

                    const attachment = new AttachmentBuilder(buffer, { name: randomName });

                    const embed = new EmbedBuilder()
                        .setTitle(rarityTitle)
                        .setImage(`attachment://${randomName}`)
                        .setColor(color);

                    const button = new ButtonBuilder()
                        .setCustomId('guess_button')
                        .setLabel('Guess')
                        .setStyle(ButtonStyle.Secondary)
                        .setEmoji(`${emojis.MAG}`);
                    
                    const row = new ActionRowBuilder().addComponents(button);
                    
                    const clientAsMember = await spawnChnl.guild.members.fetchMe();
                    if (clientAsMember.permissions.has(PermissionFlagsBits.SendMessages)) {
                        const msg = await spawnChnl.send({ 
                            embeds: [embed], 
                            components: [row],
                            files: [attachment]
                        });
                        await newSpawn(spawnChnl.id, msg.id, code);
                    }
                } catch (err) {
                    adlog('error', 'spawn', err.stack || err.message);
                }
            })
        }
    
        setTimeout(() => {
            spawnCountry();
            setInterval(spawnCountry, h(1));
        }, spawnTime());
    
        setTimeout(() => {
            backup();
            setInterval(backup, h(24));
        }, backupTime());
    }
}