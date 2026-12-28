// Items with custom behaviour.
export default function (game) {
  game.onUseItem('homeward_stone', ({ player }) => {
    if (game.now < player.fightUntil) { player.notice('You cannot focus during a fight.', 'bad'); return true; }
    if (game.take(player, 'homeward_stone')) game.teleport(player, game.game.world.start);
    return true;
  });
}
