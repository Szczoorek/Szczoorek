// Things in the world that react to players.
export default function (game) {
  // Doors open and close, and shut themselves after a while.
  game.onUseObject('door_closed', at => {
    game.setObject(at, 'door_open');
    const close = () => {
      if (game.object(at) !== 'door_open') return;
      if (game.game.map.crowd(at.x, at.y, at.z)) return game.after(3, close);
      game.setObject(at, 'door_closed');
    };
    game.after(12, close);
  });
  game.onUseObject('door_open', at => {
    if (!game.game.map.crowd(at.x, at.y, at.z)) game.setObject(at, 'door_closed');
  });

  game.onUseObject('storage_chest', ({ player, x, y }) => game.openDepot(player, x, y));

  // Berries grow back.
  game.onUseObject('berry_bush', at => {
    const n = game.random(2, 5);
    if (!game.give(at.player, 'berries', n)) return at.player.notice('Your bag is full.', 'bad');
    at.player.notice(`You pick ${n} berries.`, 'good');
    game.setObject(at, 'berry_bush_empty');
    game.after(90, () => { if (game.object(at) === 'berry_bush_empty') game.setObject(at, 'berry_bush'); });
  });

  game.onUseObject('well', ({ player }) => {
    if (game.now < (player.storage.well ?? 0)) return player.notice('You are not thirsty.');
    player.storage.well = game.now + 60000;
    game.heal(player, 25);
    player.notice('Cold and clear. You feel better.', 'good');
  });

  game.onUseObject('sign', ({ player }) => player.notice('Alderwick. West: goblins. East: graveyard. South: desert. North: think twice.'));

  game.on('login', ({ player }) => player.tell(7, '', `${game.content.config.server.motd} Type /help for commands.`));
}
