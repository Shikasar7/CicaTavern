// @ts-check
// One turn-local record. No member pointers are written into replayable state.
export function offeredPair(state, unit) {
  if (!state.resonance || state.resonanceReport || state.hold || state.pin || state.over) return null
  const hero = state.units[0]
  if (!unit.ally || unit.life <= 0 || unit.windup || unit.stun > 0 || hero.life <= 0 || hero.commander) return null
  return state.resonance.pairs[unit.id] ?? null
}

export function beginPair(state, command, heroCommand, events) {
  if (!command) return null
  const pet = state.units.find(u => u.id === command.who)
  const hero = state.units[0]
  const pair = state.resonance.pairs[pet.id]
  const target = pair.effect === 'dive' ? command.target : heroCommand.target ?? hero.windup?.target
  const joint = { pair, pet, hero, target, ready: false, result: '' }
  if (pair.effect === 'armour') present(joint, events)
  return joint
}

function present(joint, events) {
  const { pair, pet } = joint
  joint.ready = true
  events.push({ type: 'resonance', by: pet.id, name: pair.name, effect: pair.effect, partner: pair.partner })
}

// The first enemy blow still taking life after block and ward. Neither poison nor reflected damage goes here.
export function absorb(joint, victim, amount, events) {
  if (!joint || joint.pair.effect !== 'armour' || victim !== joint.hero || !amount || joint.result || !joint.pet.life) return 0
  const held = Math.min(amount, Math.floor(victim.maxLife * joint.pair.absorb))
  joint.result = '挡下' + held + '点伤害'
  events.push({ type: 'absorb', by: joint.pet.id, target: victim.id, amount: held })
  return held
}

export function pairedHit(joint, state, foe, events, blow, exposed = false) {
  const { pet, pair } = joint
  if (!pet.life || !foe?.life) return
  if (!joint.ready) present(joint, events)
  const before = foe.life
  const interrupt = pair.effect === 'dive' && foe.charging
  blow(state, pet, foe, exposed ? pair.exposed : pair.power, events)
  const hit = '对' + foe.name + '造成' + (before - foe.life) + '点伤害'
  if (pair.effect === 'armour') joint.result += '，反击' + hit
  if (pair.effect === 'chase') joint.result = (exposed ? '抓住破绽，' : '') + '追击' + hit
  if (pair.effect === 'dive') {
    joint.result = hit
    if (interrupt && foe.life) {
      if (foe.charging) events.push({ type: 'status', target: foe.id, status: 'interrupt' })
      foe.charging = false
      joint.result += '，打断了蓄力'
    } else if (foe.life) joint.result += '，命中时没有可打断的蓄力'
  }
}

// Called once per action, before trait follow-ups. Multi-hit attacks can trigger only one chase or echo.
export function afterAttack(joint, state, command, events, from, exposed, blow) {
  if (!joint.pet.life || !['attack', 'skill', 'release'].includes(command.kind)) return
  const hit = events.slice(from).some(e => e.type === 'hit' && e.by === 'player' && e.amount > 0 && (joint.pair.effect === 'echo' || e.target === joint.target))
  if (!hit) return
  if (joint.pair.effect === 'echo') present(joint, events)
  if (joint.pair.effect === 'chase') pairedHit(joint, state, state.units.find(u => u.id === joint.target), events, blow, exposed)
}

export function endPair(joint, state, events) {
  const { pet, pair } = joint
  if (pair.effect === 'echo' && joint.ready && pet.life && !state.over) {
    let total = 0
    for (const u of state.units) {
      if (u.side !== 'player' || !u.life || u.life >= u.maxLife) continue
      const amount = Math.min(u.maxLife - u.life, Math.max(1, Math.floor(u.maxLife * pair.heal)))
      total += amount
      u.life += amount
      events.push({ type: 'heal', by: pet.id, target: u.id, amount, life: u.life })
    }
    joint.result = '回合末全队共恢复' + total + '点生命'
  }
  const result = joint.result || (pair.effect === 'armour' ? '未挡下伤害' : pair.effect === 'echo' ? '回音消散' : '未能命中原目标')
  state.resonanceReport = pair.partner + '与' + (pet.shifted || pet.shown || pet.name) + '「' + pair.name + '」' + result
  events.push({ type: 'resonanceResult', text: state.resonanceReport })
}
