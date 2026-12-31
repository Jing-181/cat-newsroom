<script setup>
import { Crosshair, House, Shield, Zap } from 'lucide-vue-next';
import { createTankGame, startTankGame, stepTankGame, TANK_FIELD, TANK_SUPPLIES } from '../../lib/tank-shooter.js';
import ArcadeBattle from './ArcadeBattle.vue';
import { drawTankScene } from './tank-canvas.js';

const game = {
  mode: 'tank', field: TANK_FIELD, instructions: '点地面移动，点敌车集火，守住猫屋',
  touchInstructions: '点按集火，拖动改道，守住猫屋',
  labels: { ready: '开始守岛', paused: '继续守岛', gameover: '再守一局' }, pauseTitle: '守岛暂停',
  create: createTankGame, start: startTankGame, step: stepTankGame, draw: drawTankScene, describe,
};

// 生命和猫屋各自结算，移动端也能从图标旁读到剩余耐久。
function describe(state) {
  const { player, base, boss } = state;
  return {
    result: base.hp ? '装甲耗尽' : '猫屋失守',
    hint: boss ? '离开红圈躲避迫击炮。首领半血会呼叫护卫，先击毁两辆护卫车。' : '自动瞄准射程内的敌车。点砖墙就能开路，钢板能挡炮，浅滩能隔水射击。',
    meter: boss && { name: `潮汐重炮 ${boss.tier}${boss.guarded ? ' · 先打护卫' : ''}`, hp: boss.hp, max: boss.maxHp },
    items: [
      { label: '猫屋', color: base.hp <= 1 || state.enemies.some(unit => unit.siege) ? '#ff8a97' : '#8cf3ce', icon: House, value: `${base.hp}/${base.maxHp}`, active: true },
      { label: '瞄准', color: '#ffda76', icon: Crosshair, value: player.blocked ? '受阻' : player.focus ? '锁定' : '自动', active: !!player.focus },
      { label: TANK_SUPPLIES.rapid.name, color: TANK_SUPPLIES.rapid.color, icon: Zap, value: player.rapid ? `${Math.ceil(player.rapid)}s` : '—', active: !!player.rapid },
      { label: TANK_SUPPLIES.shield.name, color: TANK_SUPPLIES.shield.color, icon: Shield, value: `${player.shield} 层`, active: !!player.shield },
    ],
  };
}
</script>

<template><ArcadeBattle :game="game" /></template>
