import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = file => fs.readFileSync(path.join(root, file), "utf8");

test("模块切换保留小岛实例，路由内容独立换页并复位滚动", () => {
  const app = read("src/App.vue");
  const shell = read('src/components/IsleShell.vue');
  assert.match(app, /<IsleShell [^>]+>.*<div class="view-swap" :key="view">.*<RouterView.*<\/IsleShell>/s);
  assert.match(shell, /<IsleScene .*<main ref="sheet".*<slot>/s);
  assert.match(shell, /sheet.value.scrollTop = 0/);
  assert.match(shell, /prefers-reduced-motion/);
  assert.match(shell, /animate.value && !prefersQuiet.value/);
  assert.match(app, /view = computed\(\(\) => route\.meta\.module/, "URL为唯一导航源");
  assert.match(app, /DeviceMode\.saveView\(view.value\)/);
  assert.match(app, /@navigate="onNavigate"/, "业务页导航入口不能断");
});

test("岛景异步加载，支持低功耗、静态回退和卸载清理", () => {
  const component = read('src/components/IsleScene.vue');
  const scene = read('src/isle/island.js');
  assert.match(component, /await import\('\.\.\/isle\/island.js'\)/);
  assert.match(component, /scene\?\.destroy\(\)/);
  assert.match(scene, /powerPreference:\s*'low-power'/);
  assert.match(scene, /webglcontextlost/);
  assert.match(scene, /document.hidden/);
  assert.match(scene, /cancelAnimationFrame\(animation\)/);
  assert.match(scene, /renderer.dispose\(\)/);
  assert.match(component, /<img class="isle-preview" src="..\/assets\/island.webp"/);
  assert.match(read('css/isle-modules.css'), /\.isle-stage\.ready:not\(\.still\) \.isle-preview.*display: none/);
  assert.match(scene, /listen\(window,'pageshow',resume\)/);
  assert.match(scene, /listen\(document,'visibilitychange',resume\)/);
  assert.match(scene, /function resume\(\).*refreshLight=true.*repaint\(\).*redraw\(\)/s);
});

test('试色沿用常驻场景，只有确认毛色写入本机外观偏好', () => {
  const shell = read('src/components/IsleShell.vue');
  const component = read('src/components/IsleScene.vue');
  assert.match(shell, /preferenceKey = 'cat-newsroom-isle-v1'/);
  assert.match(shell, /localStorage\.setItem\(preferenceKey, .*coat: coat\.value/);
  assert.match(shell, /<IsleScene [^>]*:coat="preview \|\| coat"/);
  assert.match(component, /coat: String/);
  assert.equal(component.match(/mountScene\(/g).length, 1);
  assert.match(component, /scene\?\.redraw\(\)/);
  // 地标和互动热区都随视角更新，读周报时保留小猫捧书动作。
  const scene = read('src/isle/island.js');
  for (const pin of ['windmill', 'ducks', 'pet']) assert.ok(component.includes(`data-pin="${pin}"`));
  assert.match(scene, /studying=.*'weekly'/);
});

test("自研 WebGPU 转场那一套已整体撤掉，不留死代码", () => {
  assert.equal(fs.existsSync(path.join(root, "src/gpu")), false, "src/gpu/ 不应残留");
  assert.equal(fs.existsSync(path.join(root, "src/lib/module-transition.js")), false);
  const app = read("src/App.vue");
  assert.doesNotMatch(app, /moduleTransition|createModuleTransition/);
  assert.doesNotMatch(app, /navigator\.gpu|inkTier|inkReason/);
  const styles = read("src/styles.css");
  assert.doesNotMatch(styles, /\.ink-pass|\.ink-veil|ink-veil-open/);
  for (const file of ["src/App.vue", "src/styles.css", "src/index.html", "src/main.js"]) {
    assert.doesNotMatch(read(file), /module-transition\.js|src\/gpu\//, `${file} 还在引用已删模块`);
  }
});

test("运行时仅使用 Vue、路由、图标和岛景引擎", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.deepEqual(Object.keys(pkg.dependencies).sort(), ["dompurify", "lucide-vue-next", "marked", "three", "vue", "vue-router"]);
  assert.deepEqual(Object.keys(pkg.devDependencies).sort(), ["@vitejs/plugin-vue", "vite"]);
});

test("文档记录岛景与旧树影的边界", () => {
  const doc = read("docs/motion-system.md");
  assert.match(doc, /IsleScene.vue/);
  assert.match(doc, /island.webp/);
  assert.match(doc, /WebGL 2/);
  assert.doesNotMatch(doc, /src\/gpu\/|module-transition\.js/);
  assert.match(doc, /leaf-shade-webgpu\.js/, "树影那部分说明不能一起删掉");
});
