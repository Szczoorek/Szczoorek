// A world event: from time to time goblins raid the western gate.
const RAID_EVERY_MINUTES = 30;

export default function (game) {
  const raid = () => {
    if (!game.players.length) return;
    game.announce('Goblins are gathering at the western gate of Alderwick!');
    const gate = { x: 468, y: 512, z: 0 };
    for (let i = 0; i < 6; i++) game.summon('goblin', { ...gate, y: gate.y + game.random(-4, 4) });
    game.summon('goblin_shaman', gate);
  };
  game.every(RAID_EVERY_MINUTES * 60, raid);
  game.command('raid', { admin: true, help: 'start the goblin raid now' }, raid);

  // Everyone hears about a slain boss.
  game.on('kill', ({ player, monster }) => {
    if (player && monster.def.boss) game.announce(`${player.name} has defeated ${monster.def.article ? 'the ' : ''}${monster.name}!`);
  });
}
