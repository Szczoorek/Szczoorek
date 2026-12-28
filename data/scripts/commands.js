// Chat commands. Admin commands work for characters listed under server.admins in config.yml.
export default function (game) {
  game.command('help', { help: 'this list' }, player => {
    const list = [...game.game.scripts.commands].filter(([, c]) => !c.admin || player.admin);
    return list.map(([name, c]) => `/${name} - ${c.help ?? ''}`).join('\n');
  });
  game.command('pos', { help: 'where you are' }, p => `x ${p.x}, y ${p.y}, floor ${p.z}`);
  game.command('online', { help: 'who is playing' }, () => `${game.players.length} online: ${game.players.map(p => `${p.name} (${p.level})`).join(', ')}`);
  game.command('time', { help: 'time of day' }, () => {
    const t = game.game.timeOfDay * 24, h = Math.floor(t);
    return `It is ${h}:${String(Math.floor((t - h) * 60)).padStart(2, '0')}.`;
  });

  // --- admin
  const admin = help => ({ admin: true, help });
  const find = name => game.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  const ahead = p => { const dx = [0, 1, 1, 1, 0, -1, -1, -1], dy = [-1, -1, 0, 1, 1, 1, 0, -1]; return { x: p.x + dx[p.dir], y: p.y + dy[p.dir], z: p.z }; };

  game.command('reload', admin('reload scripts from disk'), p => {
    game.game.scripts.reloader?.().then(m => p.tell(7, '', m), e => p.tell(7, '', `Reload failed: ${e.message}`));
    return 'Reloading...';
  });
  game.command('goto', admin('x y [floor], or a player or NPC name'), (p, args, rest) => {
    const n = args.map(Number);
    if (args.length >= 2 && n.every(Number.isFinite)) {
      const to = { x: n[0], y: n[1], z: n[2] ?? 0 };
      if (!game.game.map.inside(to.x, to.y, to.z)) return 'Outside the map.';
      game.teleport(p, to);
      return;
    }
    const c = [...game.game.creatures.values()].find(c => c.name.toLowerCase().startsWith(rest.toLowerCase()));
    if (!c) return `Nobody is called "${rest}".`;
    game.teleport(p, c);
  });
  game.command('item', admin('item_key [count]'), (p, [key, n]) => {
    if (!game.content.items.get(key)) return `Unknown item "${key}".`;
    return `Added ${game.give(p, key, Number(n) || 1)} ${key}.`;
  });
  game.command('spawn', admin('monster_key [count]'), (p, [key, n]) => {
    if (!game.content.monsters.get(key)) return `Unknown monster "${key}".`;
    for (let i = 0; i < Math.min(50, Number(n) || 1); i++) game.summon(key, ahead(p));
  });
  game.command('level', admin('number'), (p, [n]) => {
    const level = Math.min(500, Math.max(1, Math.floor(Number(n)) || 1));
    p.level = level;
    p.exp = Math.ceil(game.content.config.formulas.expForLevel({ level }));
    p.recompute(); p.hp = p.maxHp; p.mana = p.maxMana;
    game.game.health(p); game.game.sendAppearance(p);
  });
  game.command('heal', admin('restore yourself'), p => { game.game.combat.cure(p); game.heal(p, p.maxHp); p.mana = p.maxMana; });
  game.command('ghost', admin('monsters ignore you'), p => { p.storage.invisible = !p.storage.invisible; return p.storage.invisible ? 'Monsters ignore you.' : 'Monsters notice you again.'; });
  game.command('hour', admin('0-24'), (p, [h]) => {
    const g = game.game;
    g.dayOffset += ((Number(h) || 0) / 24 - g.timeOfDay + 1) % 1;
    for (const o of game.players) g.sendTime(o);
  });
  game.command('say', admin('message to everyone'), (p, a, rest) => { game.announce(rest); });
  game.command('kick', admin('player'), (p, a, rest) => { const t = find(rest); if (!t) return 'Not online.'; t.online = false; t.fightUntil = 0; });
  game.command('mute', admin('player minutes'), (p, args) => {
    const minutes = Number(args.pop()) || 10, t = find(args.join(' '));
    if (!t) return 'Not online.';
    t.mutedUntil = game.now + minutes * 60000;
    return `Muted ${t.name} for ${minutes} minutes.`;
  });

  // World building: changes are saved in the database and survive restarts.
  const edit = (p, change) => { const at = ahead(p); game.game.applyEdit({ ...at, ...change }); game.game.storage.saveMapEdit({ ...at, ...change }); };
  game.command('place', admin('object_key, in front of you'), (p, [key]) => { if (!game.content.objects.get(key)) return `Unknown object "${key}".`; edit(p, { object: key }); });
  game.command('ground', admin('ground_key, in front of you'), (p, [key]) => { if (!game.content.grounds.get(key)) return `Unknown ground "${key}".`; edit(p, { ground: key }); });
  game.command('clear', admin('remove the object in front of you'), p => edit(p, { object: '' }));
}
