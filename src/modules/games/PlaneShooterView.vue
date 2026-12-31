<script setup>
import { ChevronsUp, Plane, Shield, Zap } from 'lucide-vue-next';
import { createPlaneGame, planePosition, PLANE_FIELD, POWERUPS, startPlaneGame, stepPlaneGame } from '../../lib/plane-shooter.js';
import ArcadeBattle from './ArcadeBattle.vue';
import { drawPlaneScene } from './plane-canvas.js';

const icons = { multi: ChevronsUp, rapid: Zap, wingman: Plane, shield: Shield };
const labels = { ready: '开始飞行', paused: '继续飞行', gameover: '再飞一局' };
const game = {
  mode: 'plane', field: PLANE_FIELD, follow: planePosition, instructions: '移动鼠标或单指拖动，自动开火',
  touchInstructions: '拖动画面或装备栏，自动开火',
  labels, pauseTitle: '飞行暂停',
  create: createPlaneGame, start: startPlaneGame, step: stepPlaneGame, draw: drawPlaneScene, describe,
};

function describe(state) {
  const player = state.player, boss = state.boss;
  const text = { multi: `×${player.multi}`, rapid: player.rapid ? `${Math.ceil(player.rapid)}s` : '—', wingman: player.wingman ? `${Math.ceil(player.wingman)}s` : '—', shield: `${player.shield} 层` };
  const pods = boss?.pods.filter(part => part.hp > 0).length;
  return {
    result: '返航结算',
    hint: boss ? '先拆两翼炮台，再攻击发光的核心。横移避开红线，双轨之间可以通行。' : '击落绿色补给机，接住装备。金岩能打碎，钢岩能挡弹，记得绕开。',
    meter: boss && { name: `风暴首领 ${boss.tier} · ${pods ? `拆炮台 ×${pods}` : '核心暴露'}`, hp: boss.hp, max: boss.maxHp },
    items: Object.entries(POWERUPS).map(([key, item]) => ({
      label: item.name, color: item.color, icon: icons[key], value: text[key],
      active: key === 'multi' ? player.multi > 1 : Boolean(player[key]),
    })),
  };
}
</script>

<template><ArcadeBattle :game="game" /></template>
