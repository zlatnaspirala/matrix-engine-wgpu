import path from "path";
import fs from "fs/promises";
import {WebSocketServer} from "ws";
import esbuild from "esbuild";

/**
 *
 * Main EditorX backend script.
 * @note 
 * This is node.js script.
 */
const ENGINE_PATH = path.resolve("../../../../");
const PUBLIC_DIR = path.join(ENGINE_PATH, "public");
const PUBLIC_RES = path.join(PUBLIC_DIR, "res");
const PROJECTS_DIR = path.join(ENGINE_PATH, "projects");
import {DEFAULT_GRAPH_JS} from "./graph.js";
import {DEFAUL_METHODS} from "./methods.js";
import {DEFAULT_SHADER_GRAPH_JS} from "./shader-graph.js";
import {AiGroq} from "./groq/groq.js";
import {AiOllama} from "./ollama/ollama.js";
import {AvailableResources} from "./ollama/get-available-resources.js";
import {SYSTEM_PROMPT, SYSTEM_PROMPT_MINI} from "./ollama/test-prompt1.js";
import {AiAnthropic} from "./ai-anthropic/ai-anthropic.js";

let PROJECT_NAME = "";

await fs.mkdir(PROJECTS_DIR, {recursive: true});
const watchers = new Map();

const wss = new WebSocketServer({port: 1243});
console.log("\x1b[1m\x1b[92m%s\x1b[0m", " Editorx websock running on ws://localhost:1243");
console.log("\x1b[92m%s\x1b[0m", "------------------------------------------");
console.log("\x1b[93m%s\x1b[0m", "- MEWGPU EditorX                         -");
console.log("\x1b[92m%s\x1b[0m", "------------------------------------------");
console.log("\x1b[93m%s\x1b[0m", "- Start you new project                  -");
console.log("\x1b[93m%s\x1b[0m", "- Load project                           -");
console.log("\x1b[93m%s\x1b[0m", "- StartUp at ./public/matrix-engine.html -");
console.log("\x1b[93m%s\x1b[0m", "- Wait self redirection to               -");
console.log("\x1b[93m%s\x1b[0m", "- ./public/<PROJECT_NAME>.html           -");
console.log("\x1b[93m%s\x1b[0m", "- When you create a project next time    -");
console.log("\x1b[93m%s\x1b[0m", "- you go directly to /<PROJECT_NAME>.html-");
console.log("\x1b[92m%s\x1b[0m", "------------------------------------------");
console.log("\x1b[1m\x1b[92m%s\x1b[0m", "-Editorx -> Support SceneEditor, FluxCodexVertex Graph and FragmentShader Graph");
console.log("\x1b[1m\x1b[92m%s\x1b[0m", "-Project can be created from editor and from code, can't be combinated.");
console.log("\x1b[92m%s\x1b[0m", "------------------------------------------");
console.log("\x1b[92m%s\x1b[0m", "- Experimental AI_TOOL Ollama            -");
console.log("\x1b[92m%s\x1b[0m", "- Experimental AI_TOOL Groq              -");
console.log("\x1b[92m%s\x1b[0m", "------------------------------------------");

let matrixOllama = new AiOllama();
let matrixGroq = new AiGroq();
let matrixAiAnthropic = new AiAnthropic();
let matrixGoogleAI = new AiAnthropic();

async function buildAllProjectsOnStartup() {
  console.log("🔨 Building all projects (startup)…");
  const items = await fs.readdir(PROJECTS_DIR, {withFileTypes: true});
  for(const dir of items) {
    if(!dir.isDirectory()) continue;
    const projectName = dir.name;
    const entry = path.join(PROJECTS_DIR, projectName, "app-gen.js");
    // App graph
    const graphFile = path.join(PROJECTS_DIR, projectName, "graph.js");
    try {
      await fs.access(graphFile);
    } catch {
      await fs.writeFile(graphFile, DEFAULT_GRAPH_JS, "utf8");
      console.log(`🧠 Created default graph.js for ${projectName}`);
    }
    // Shader graph
    const shaderGraphFile = path.join(PROJECTS_DIR, projectName, "shader-graphs.js");
    try {
      await fs.access(shaderGraphFile);
    } catch {
      await fs.writeFile(shaderGraphFile, DEFAULT_SHADER_GRAPH_JS, "utf8");
      console.log(`🧠 Created default shader-graphs.js for ${projectName}`);
    }
    const mname = projectName + "_methods.js";
    const methodsFile = path.join(PUBLIC_DIR, mname);
    try {
      await fs.access(methodsFile);
    } catch {
      await fs.writeFile(methodsFile, DEFAUL_METHODS, "utf8");
      console.log(`🧠 Created default methods.js for ${projectName}`);
    }
    try {
      await fs.access(entry);
    } catch {
      console.warn(`⚠️ Skipping ${projectName} (no app-gen.js)`);
      continue;
    }
    const outfile = path.join(PUBLIC_DIR, `${projectName}.js`);
    try {
      await esbuild.build({
        entryPoints: [entry],
        bundle: true,
        outfile,
        format: "esm",
        sourcemap: true,
        platform: "browser",
        minify: false,
        external: ["typedoc"],
        logOverride: {
          'direct-eval': 'silent',
        }
      });
      console.log(`✅ Built ${projectName}`);
      const htmlFile = path.join(PUBLIC_DIR, `${projectName}.html`);
      try {
        await fs.access(htmlFile);
      } catch {
        const html = new CodeBuilder();
        html.addLine(createHTMLProjectDocument(projectName));
        await html.saveTo(htmlFile);
        console.log(`📄 Created ${projectName}.html`);
      }
    } catch(err) {
      console.error(`❌ Failed to build ${projectName}`, err.message);
    }
  }

  console.log("✅ Startup build finished");
}

export class CodeBuilder {
  constructor() {
    this.lines = [];
  }

  addLine(line) {
    this.lines.push(line + "\n");
  }

  addEmptyLine() {
    this.lines.push("\n");
  }

  toString() {
    return this.lines.join("");
  }

  async saveTo(filePath) {
    await fs.writeFile(filePath, this.toString());
  }
}

await buildAllProjectsOnStartup();

wss.on("connection", ws => {
  ws.on("message", async (msg) => {
    try {
      msg = JSON.parse(msg);
      if(msg.action === "aiGenGraphCall") {
        aiGenGraphCall(msg, ws);
      } else if(msg.action === "lp") {
        const folder = path.join(PROJECTS_DIR, "");
        const items = await fs.readdir(folder, {withFileTypes: true});
        ws.send(JSON.stringify({
          projects: "projects",
          ok: true,
          payload: items.map(d => ({
            name: d.name,
            isDir: d.isDirectory()
          }))
        }));
      } else if(msg.action === "list") {
        const rel = "";
        const folder = path.join(PUBLIC_RES, rel);
        const items = await fs.readdir(folder, {withFileTypes: true});
        ws.send(JSON.stringify({
          listAssets: "list-assets",
          ok: true,
          rootFolder: PUBLIC_RES,
          payload: items.map(d => ({
            name: d.name,
            isDir: d.isDirectory()
          }))
        }));
      } else if(msg.action === "cnp") {
        cnp(ws, msg);
      } else if(msg.action === "watch") {
        console.log("action [WATCH]", msg.name);
        buildProject(msg.name, ws, 'Watch activated')
      } else if(msg.action === "stop-watch") {
        console.log("action [WATCH]");
        stopWatch(msg.name, ws)
      } else if(msg.action === "nav-folder") {
        console.log("nav-folder [WATCH]");
        navFolder(msg, ws);
      } else if(msg.action == "file-detail") {
        fileDetail(msg, ws);
      } else if(msg.action == "addCube") {
        addCube(msg, ws);
      } else if(msg.action == "addSphere") {
        addSphere(msg, ws);
      } else if(msg.action == "addGlb") {
        addGlb(msg, ws);
      } else if(msg.action == "addObj") {
        addObj(msg, ws);
      } else if(msg.action == "save-methods") {
        saveMethods(msg, ws);
      } else if(msg.action == "save-graph") {
        saveGraph(msg, ws);
      } else if(msg.action == "save-shader-graph") {
        saveShaderGraph(msg, ws);
      } else if(msg.action == "load-shader-graph") {
        loadShaderGraph(msg, ws);
      } else if(msg.action == "delete-shader-graph") {
        deleteShaderGraph(msg, ws);
      } else if(msg.action == "get-shader-graphs") {
        getShaderGraphs(msg, ws);
      } else if(msg.action == "delete-obj") {
        deleteSceneObject(msg, ws);
      } else if(msg.action == "updatePos") {
        updatePos(msg, ws);
      } else if(msg.action == "updateRot") {
        updateRot(msg, ws);
      } else if(msg.action == "updateScale") {
        updateScale(msg, ws);
      } else if(msg.action == "useScale") {
        useScale(msg, ws);
      } else if(msg.action == "sendClientResourceFullData") {
        internal_navFolder(msg, ws);
      }

    } catch(err) {
      ws.send(JSON.stringify({ok: false, error: err.message}));
    }
  });
});

function CBimport() {
  return `import MatrixEngineWGPU from "../../src/world.js";
import {downloadMeshes} from '../../src/engine/loader-obj.js';
import {uploadGLBModel} from "../../src/engine/loaders/webgpu-gltf.js";
import graph from "./graph.js";
import {shaderGraphsProdc} from "./shader-graphs.js";
import {addRaycastsListener} from "../../src/engine/raycast.js";

const __editorSleep = ms => new Promise(resolve => setTimeout(resolve, ms));

async function __waitForEditorSceneObject(app, name, timeout = 10000) {
  const startedAt = Date.now();
  while(Date.now() - startedAt < timeout) {
    const obj = app.getSceneObjectByName(name);
    if(obj) return obj;
    await __editorSleep(16);
  }
  console.warn("Editor scene object " + name + " did not become ready within " + timeout + "ms.");
  return null;
}
`;
}

function CBoptions(p, n, pName, physicsLib, camera) {
  return `
  {
  ${p ?
      physicsLib == 1 ? 'useJolt: true,' :
        physicsLib == 2 ? 'useAmmo: true,' :
          physicsLib == 3 ? 'useCannon: true,' :
            physicsLib == 4 ? 'useMatter: true,' :
              'dontUsePhysics: true,' : 'dontUsePhysics: true,'}
  useEditor: true,
  projectType: "created from editor",
  ${pName ? `projectName: '${pName}',` : ""}
  canvasSize: 'fullscreen',
  mainCameraParams: {
    type:  ${camera == 1 ? '"WASD"' : camera == 2 ? '"firstPersonCamera"' : camera == 3 ? '"RPG"' : camera == 4 ? '"cinematicCamera"' : '"WASD"'},
    responseCoef: 1000
  },
  clearColor: {r: 0, b: 0, g: 0, a: 1}
}
  `;
}

async function cnp(ws, msg) {
  const content = new CodeBuilder();
  let p = false;
  let n = false;
  content.addLine(CBimport());

  if(msg.features.physics) {
    // console.log('Add physics...');
    p = true;
    if(msg.features.networking) {
      n = true;
      // console.log('Add net ...');
    } else {
      n = false;
      // console.log('no net ...');
    }
  } else {
    // console.log('no physics...');
    if(msg.features.networking) {
      // console.log('Add net ...');
      n = true;
    } else {
      // console.log('no net ...');
      n = false;
    }
  }

  content.addLine(`let app = new MatrixEngineWGPU(`);
  content.addLine(CBoptions(p, n, msg.name, msg.features.physicsLib, msg.features.camera));
  content.addLine(`, async (app) => {`);
  if(p) content.addLine(`addEventListener('PhysicsReady', async () => { `);

  content.addLine(`// [prevent - double call]`);
  content.addLine(`if (typeof app.loaded !== 'undefined') return;`);
  content.addLine(`app.loaded = true;`);

  content.addLine(`// [only for projects created from editor]`);
  content.addLine(`app.graph = graph;`);
  content.addLine(` shaderGraphsProdc.forEach((gShader) => {`);
  content.addLine(`   let shaderReady = JSON.parse(gShader.content);`);
  content.addLine(`   app.shadersPack[gShader.name] = shaderReady.final;`);
  content.addLine(`   if (typeof shaderReady.final === "undefined") console.warn(\`Shader \${shaderReady.name} is not compiled.\`);`);
  content.addLine(` });`);

  // not sure for now - for prodc final...
  content.addLine(`addRaycastsListener("canvas1", "mousedown");`);

  content.addLine(`// Avoid position y 0 vs floor zero !`);
  content.addLine(`app.getCamera().setPosition(0,4,0)`);

  // graph
  content.addLine(`// [light]`);
  content.addLine(`app.addLight();`);

  content.addLine(`
      // ME START FLOOR addCube\n
      downloadMeshes({mesh: "./res/meshes/blender/plane.obj"}, (m) => {
          let texturesPaths = ['./res/textures/floor1.webp'];
          app.addMeshObj({
            material: { type: 'standard' },
            position: {x: 0, y: 0, z: -20}, rotation: {x: 0, y: 0, z: 0}, rotationSpeed: {x: 0, y: 0, z: 0},
            texturesPaths: texturesPaths,
            name: 'FLOOR',
            mesh: m.mesh,
            raycast: {enabled: true, radius: 1},
            physics: {enabled: false, geometry: "Cube"},
            pointerEffect: {
              enabled: true,
              gizmoEffect: true
          },
          });
        }, {scale: [25, 1, 25]});\n
      // ME END FLOOR addCube\n
  `);

  content.addLine(`// [MAIN_REPLACE2]`);
  if(p) content.addLine(` })`);
  content.addLine(`})`);
  content.addLine(`window.app = app;`);

  const name = msg.name || "noname";
  const id = `${name}`;
  const objFolder = path.join(PROJECTS_DIR, id);
  let payload = {
    redirect: true,
    id,
    name,
    absolutePath: path.join(objFolder, `${msg.name}.json`),
    PROJECTS_DIR: PROJECTS_DIR,
    projectData: path.join(id, `${msg.name}.json`),
    physics: p,
    networking: n
  };
  await fs.mkdir(objFolder, {recursive: true});
  await fs.writeFile(
    path.join(objFolder, `${msg.name}.json`),
    JSON.stringify(payload, null, 2)
  );

  await content.saveTo(path.join(objFolder, 'app-gen.js'));

  buildProject(name, ws, payload);
}

async function buildProject(projectName, ws, payload) {

  if(watchers.has(projectName)) {
    console.log(`⚠️ Watcher for ${projectName} is already running...`);
    ws.send(JSON.stringify({
      name: projectName,
      ok: true,
      payload: "watcher is already running..."
    }))
    return;
  }

  const entry = path.join(PROJECTS_DIR, projectName, "app-gen.js");
  const outfile = path.join(PUBLIC_DIR, `${projectName}.js`);
  const context = await esbuild.context({
    entryPoints: [entry],
    bundle: true,
    outfile,
    format: "esm",
    sourcemap: true,
    platform: "browser",
    minify: false,
    external: ["typedoc"],
    logOverride: {
      'direct-eval': 'silent',
    }
  });
  await context.watch();
  console.log(`Watching & bundling ${projectName} → ${outfile}`);
  watchers.set(projectName, context);
  PROJECT_NAME = projectName;
  console.log(`👀 Started watcher for ${projectName}`);

  const htmldoc = new CodeBuilder();
  htmldoc.addLine(createHTMLProjectDocument(projectName));
  const outHtmlFile = path.join(PUBLIC_DIR, `${projectName}.html`);
  htmldoc.saveTo(outHtmlFile);

  await buildAllProjectsOnStartup();

  ws.send(JSON.stringify({
    name: projectName,
    ok: true,
    payload: payload
  }))
}

async function stopWatch(projectName, ws) {
  const ctx = watchers.get(projectName);
  if(!ctx) {
    console.log("No watcher for project:", projectName);
    ws.send(JSON.stringify({
      name: projectName,
      ok: true,
      payload: "watcher already terminated..."
    }))
    return;
  }

  await ctx.dispose();
  watchers.delete(projectName);
  console.log("🛑 Watch stopped for", projectName);
  ws.send(JSON.stringify({
    name: projectName,
    ok: true,
    payload: "stop-watch done"
  }))
}

function createHTMLProjectDocument(name) {
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <link rel="manifest" href="manifest.web" />
    <title>${name}</title>
    <meta name="description" content="Web Editor for Matrix Engine webGPU. Created by Nikola Lukic zlatnaspirala@gmail.com 2025" />
    <meta http-equiv="content-type" content="text/html; charset=utf-8" />
    <link defer rel="stylesheet" href="css/style.css" />
    <link rel="apple-touch-icon" href="res/icons/512.webp" />
    <meta name="mobile-web-app-capable" content="yes" />
    <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
    <meta name="theme-color" content="#000000" />
    <meta name="viewport" content="width=device-width,initial-scale=1.0,minimal-ui" />
    <link rel="icon" type="image/png" sizes="512x512" href="res/icons/512.webp" />
    // <script src="./hacker-timer/hack-timer-worker.min.js"></script>
  </head>
  <body allow="autoplay" class="meBody">
    <script src="${name}.js"></script>
    <div id="msgBox" class="msg-box animate1" onclick="mb.copy()"></div>
    <div id="log" class="msg-box animate1">matrix-engine-autogen</div>
    <div id="matrix-net"></div>
  </body>
</html>
  `;
}

async function navFolder(data, ws) {
  const folder = path.join(data.rootFolder, data.name);
  const items = await fs.readdir(folder, {withFileTypes: true});
  ws.send(JSON.stringify({
    listAssets: "list-assets",
    ok: true,
    rootFolder: path.join(data.rootFolder, data.name),
    payload: items.map(d => ({
      name: d.name,
      isDir: d.isDirectory()
    }))
  }));
}

async function fileDetail(msg, ws) {
  const folder = path.join(msg.rootFolder, msg.name);
  try {
    const stat = await fs.stat(folder);
    const details = {
      path: folder,
      isFile: stat.isFile(),
      isDirectory: stat.isDirectory(),
      size: stat.size,
      created: stat.birthtime,
      modified: stat.mtime,
    };
    ws.send(JSON.stringify({
      ok: true,
      details: details
    }));
  } catch(err) {
    console.error("Error:", err);
    ws.send(JSON.stringify({error: err.message}));
  }
}

async function addCube(msg, ws) {
  const content = new CodeBuilder();
  content.addLine(` // ME START ${msg.options.index} ${msg.action}`);
  content.addLine(` downloadMeshes({cube: "./res/meshes/blender/cube.obj"}, (m) => { `);
  content.addLine(`   let texturesPaths = ['./res/textures/cube-g1-extra_low.png']; `);
  content.addLine(`   app.addMeshObj({`);
  content.addLine(`     position: {x: 0, y: 0, z: -20}, rotation: {x: 0, y: 0, z: 0}, rotationSpeed: {x: 0, y: 0, z: 0},`);
  content.addLine(`     texturesPaths: [texturesPaths],`);
  content.addLine(`     name: '${msg.options.index}',`);
  content.addLine(`     mesh: m.cube,`);
  content.addLine(`     raycast: {enabled: true, radius: 1},`);
  content.addLine(`     physics: {enabled: ${msg.options.physics}, geometry: "Cube"}`);
  content.addLine(`   }); `);
  content.addLine(` }, {scale: [1, 1, 1]});  `);
  content.addLine(` // ME END ${msg.options.index} ${msg.action}`);

  const objScript = path.join(PROJECTS_DIR, msg.projectName + "\\app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = text.replace('// [MAIN_REPLACE2]',
      `
      ${content.toString()} \n
      // [MAIN_REPLACE2]`);
    saveScript(objScript, text, ws);
  })
}

async function saveScript(path, text, ws) {
  fs.writeFile(path, text, "utf8").then((e) => {
    const refresh = 'refresh';
    console.log(refresh);
    ws.send(JSON.stringify({
      ok: true,
      refresh: refresh
    }));
  }).catch((err) => {
    console.log('write file ERR', err)
  });
}

async function saveMethods(msg, ws) {
  const folderPerProject = path.join(PROJECTS_DIR, PROJECT_NAME);
  fs.mkdir(folderPerProject, {recursive: true});
  const file = path.join(folderPerProject, "methods.js");
  const content =
    "export default " +
    JSON.stringify(msg.methodsContainer, null, 2) +
    ";\n";
  fs.writeFile(file, content, "utf8").then((e) => {console.log("Saved methods.js")});
  let name = PROJECT_NAME + "_methods.js"
  const finalPack = path.join(PUBLIC_DIR, name);
  const contentPublic =
    "export default " +
    JSON.stringify(msg.methodsContainer, null, 2) +
    ";\n";
  fs.writeFile(finalPack, contentPublic, "utf8").then((e) => {
    ws.send(JSON.stringify({ok: true, methodSaves: 'OK'}));
    console.log("Saved methods.js");
  });
}

// FLUXCODEXSHADER
async function saveGraph(msg, ws) {
  console.log('[backend] saveGraph PROJECT_NAME: ', PROJECT_NAME);
  // console.log('[backend] saveGraph : ', msg.graphData);
  const folderPerProject = path.join(PROJECTS_DIR, PROJECT_NAME);
  fs.mkdir(folderPerProject, {recursive: true});
  const file = path.join(folderPerProject, "graph.js");
  const content =
    "export default " +
    msg.graphData +
    ";\n";
  fs.writeFile(file, content, "utf8").then((e) => {
    ws.send(JSON.stringify({ok: true, methodSaves: 'OK'}));
    console.log("Saved app graph.js");
  });
}

// FLUXCODEXSHADER
async function saveShaderGraph(msg, ws) {
  const folderPerProject = path.join(PROJECTS_DIR, PROJECT_NAME);
  await fs.mkdir(folderPerProject, {recursive: true});
  const file = path.join(folderPerProject, "shader-graphs.js");
  let graphs = [];
  try {
    const existingContent = await fs.readFile(file, "utf8");
    const match = existingContent.match(/export let shaderGraphsProdc = (\[[\s\S]*\]);?/);
    if(match) {
      graphs = JSON.parse(match[1]);
    }
  } catch(err) {
    console.log("[saveShaderGraph]No existing shader-graphs.js, creating new");
  }
  const newGraph = msg.graphData;
  // Find and update, or add new
  const existingIndex = graphs.findIndex(g => g.name === newGraph.name);
  if(existingIndex !== -1) {
    graphs[existingIndex] = newGraph;
  } else {
    graphs.push(newGraph);
  }
  const content = `export let shaderGraphsProdc = ${JSON.stringify(graphs, null, 2)};\n`;
  await fs.writeFile(file, content, "utf8");
  ws.send(JSON.stringify({
    ok: true,
    methodSaves: 'OK',
    graphName: newGraph.name,
    graphs: graphs
  }));
  console.log(`Saved shader graph: ${newGraph.name}`);
}

async function loadShaderGraph(msg, ws) {
  console.log("[loadShaderGraph] ");
  const folderPerProject = path.join(PROJECTS_DIR, PROJECT_NAME);
  await fs.mkdir(folderPerProject, {recursive: true});
  const file = path.join(folderPerProject, "shader-graphs.js");
  let graphs = [];
  try {
    const existingContent = await fs.readFile(file, "utf8");
    const match = existingContent.match(/export let shaderGraphsProdc = (\[[\s\S]*?\]);?\s*$/);
    if(match) {
      const cleaned = match[1].replace(/,\s*([}\]])/g, '$1');
      graphs = JSON.parse(cleaned);
    }
  } catch(err) {
    console.log("[getShaderGraphs] error :", err);
  }
  let newGraph;
  // Find and update, or add new
  const existingIndex = graphs.findIndex(g => g.name === msg.name);
  if(existingIndex !== -1) {
    newGraph = graphs[existingIndex];
  } else {
    newGraph = null;
  }
  ws.send(JSON.stringify({
    ok: true,
    methodLoads: 'OK',
    graph: newGraph
  }));
  console.log(`Saved shader graph: ${newGraph}`);
}

async function getShaderGraphs(msg, ws) {
  console.log("[getShaderGraphs] msg.projectName ", msg.projectName);
  const folderPerProject = path.join(PROJECTS_DIR, msg.projectName);
  await fs.mkdir(folderPerProject, {recursive: true});
  const file = path.join(folderPerProject, "shader-graphs.js");
  let graphs = [];
  try {
    const existingContent = await fs.readFile(file, "utf8");
    const match = existingContent.match(/export let shaderGraphsProdc = (\[[\s\S]*?\]);?\s*$/);
    if(match) {
      const cleaned = match[1].replace(/,\s*([}\]])/g, '$1');
      graphs = JSON.parse(cleaned);
    }
  } catch(err) {
    console.log("[getShaderGraphs] error :", err);
  }
  ws.send(JSON.stringify({
    ok: true,
    methodLoads: 'OK',
    shaderGraphs: graphs
  }));
}

async function deleteShaderGraph(msg, ws) {
  const folderPerProject = path.join(PROJECTS_DIR, PROJECT_NAME);
  await fs.mkdir(folderPerProject, {recursive: true});

  const file = path.join(folderPerProject, "shader-graphs.js");
  let graphs = [];

  try {
    const existingContent = await fs.readFile(file, "utf8");
    const match = existingContent.match(/export let shaderGraphsProdc = (\[[\s\S]*\]);?/);
    if(match) {
      graphs = JSON.parse(match[1]);
    }
  } catch(err) {
    console.log("shader-graphs.js not found or empty");
  }

  // 🔥 DELETE BY NAME
  const beforeCount = graphs.length;
  graphs = graphs.filter(g => g.name !== msg.name);
  const afterCount = graphs.length;

  // rewrite file
  const out = `export let shaderGraphsProdc = ${JSON.stringify(graphs, null, 2)};`;
  await fs.writeFile(file, out, "utf8");

  ws.send(JSON.stringify({
    ok: true,
    methodLoads: 'OK',
    shaderGraphs: graphs
  }));
}

function getNameFromPath(p) {
  return p.split(/[/\\]/).pop().replace(/\.[^/.]+$/, "");
}

async function addGlb(msg, ws) {
  const content = new CodeBuilder();
  msg.options.path = msg.options.path.replace(/\\/g, '/');
  content.addLine(` // ME START ${getNameFromPath(msg.options.path)}`);
  content.addLine(` var glbFile01 = await fetch('${msg.options.path}').then(res => res.arrayBuffer().then(buf => uploadGLBModel(buf, app.device)));`);
  content.addLine(`   texturesPaths = ['./res/textures/cube-g1-extra_low.png']; `);
  content.addLine(`    app.addGlbObjInctance({ `);
  content.addLine(`     position: {x: 0, y: 0, z: -20}, rotation: {x: 0, y: 0, z: 0}, rotationSpeed: {x: 0, y: 0, z: 0},`);
  content.addLine(`     texturesPaths: [texturesPaths],`);
  content.addLine(`     scale: [2, 2, 2],`);
  content.addLine(`     name:  app.getNameFromPath('${msg.options.path}'),`);
  content.addLine(`     material: {type: 'standard', useTextureFromGlb: true},`);
  content.addLine(`     raycast: {enabled: true, radius: 1},`);
  content.addLine(`     pointerEffect: {enabled: true},`);
  content.addLine(`     physics: {enabled: ${msg.options.physics}, geometry: "Cube"}`);
  content.addLine(`   }, null, glbFile01);`);
  content.addLine(` // ME END ${getNameFromPath(msg.options.path)}`);

  const objScript = path.join(PROJECTS_DIR, PROJECT_NAME + "\\app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = text.replace('// [MAIN_REPLACE2]',
      `
      ${content.toString()} \n
      // [MAIN_REPLACE2]`);
    saveScript(objScript, text, ws);
  })
}

async function addObj(msg, ws) {
  msg.options.path = msg.options.path.replace(/\\/g, '/');
  console.log('msg', msg.options.path);
  const content = new CodeBuilder();
  content.addLine(` // ME START ${msg.options.index}`);
  content.addLine(` downloadMeshes({cube: "${msg.options.path}"}, (m) => { `);
  content.addLine(`   const texturesPaths = ['./res/textures/cube-g1-extra_low.png']; `);
  content.addLine(`   app.addMeshObj({`);
  content.addLine(`     position: {x: 0, y: 0, z: -20}, rotation: {x: 0, y: 0, z: 0}, rotationSpeed: {x: 0, y: 0, z: 0},`);
  content.addLine(`     texturesPaths: [texturesPaths],`);
  content.addLine(`     name: '${msg.options.index}',`);
  content.addLine(`     mesh: m.cube,`);
  content.addLine(`     raycast: {enabled: true, radius: 1},`);
  content.addLine(`     physics: {enabled: ${msg.options.physics}, geometry: "Cube"}`);
  content.addLine(`   }); `);
  content.addLine(` }, {scale: [1, 1, 1]});  `);
  content.addLine(` // ME END ${msg.options.index}`);

  const objScript = path.join(PROJECTS_DIR, msg.projectName, "app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = text.replace('// [MAIN_REPLACE2]',
      `
      ${content.toString()} \n
      // [MAIN_REPLACE2]`);

    saveScript(objScript, text, ws);
  })
}

async function addSphere(msg, ws) {
  const content = new CodeBuilder();
  content.addLine(` // ME START ${msg.options.index} ${msg.action}`);
  content.addLine(` downloadMeshes({sphere: "./res/meshes/shapes/sphere.obj"}, (m) => { `);
  content.addLine(`   let texturesPaths = ['./res/textures/cube-g1-extra_low.png']; `);
  content.addLine(`   app.addMeshObj({`);
  content.addLine(`     position: {x: 0, y: 0, z: -20}, rotation: {x: 0, y: 0, z: 0}, rotationSpeed: {x: 0, y: 0, z: 0},`);
  content.addLine(`     texturesPaths: [texturesPaths],`);
  content.addLine(`     name: "${msg.options.index}",`);
  content.addLine(`     mesh: m.sphere,`);
  content.addLine(`     raycast: {enabled: true, radius: 1},`);
  content.addLine(`     physics: {enabled: ${msg.options.physics}, geometry: "Sphere"}`);
  content.addLine(`   }); `);
  content.addLine(` }, {scale: [1, 1, 1]});  `);
  content.addLine(` // ME END ${msg.options.index} ${msg.action}`);

  const objScript = path.join(PROJECTS_DIR, msg.projectName + "\\app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = text.replace('// [MAIN_REPLACE2]',
      `
      ${content.toString()} \n
      // [MAIN_REPLACE2]`);
    saveScript(objScript, text, ws);
  })
}

// update procedure
async function updatePos(msg, ws) {
  //  // inputFor: "Cube_0" property: "x" propertyId: "position" value: "1"
  console.log('msg pos update :', msg.data);
  const content = new CodeBuilder();
  content.addLine(` // ME START ${msg.data.inputFor} ${msg.action + msg.data.property}`);
  content.addLine(` const obj = await __waitForEditorSceneObject(app, ${JSON.stringify(msg.data.inputFor)});`);
  content.addLine(` if(obj) obj.position.Set${msg.data.property.toUpperCase()}(${msg.data.value});`);
  content.addLine(` // ME END ${msg.data.inputFor} ${msg.action + msg.data.property}`);

  const objScript = path.join(PROJECTS_DIR, msg.projectName + "\\app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = removeSceneBlock(text, (msg.action + msg.data.property), msg.data.inputFor);
    text = text.replace('// [MAIN_REPLACE2]', `${content.toString()} \n // [MAIN_REPLACE2]`);
    saveScript(objScript, text, ws);
  })
}

async function updateRot(msg, ws) {
  //  // inputFor: "Cube_0" property: "x" propertyId: "position" value: "1"
  console.log('msg rot update :', msg.data);
  const content = new CodeBuilder();
  content.addLine(` // ME START ${msg.data.inputFor} ${msg.action + msg.data.property}`);
  content.addLine(` const obj = await __waitForEditorSceneObject(app, ${JSON.stringify(msg.data.inputFor)});`);
  content.addLine(` if(obj) obj.rotation.${msg.data.property} = ${msg.data.value};`);
  content.addLine(` // ME END ${msg.data.inputFor} ${msg.action + msg.data.property}`);

  const objScript = path.join(PROJECTS_DIR, msg.projectName + "\\app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = removeSceneBlock(text, (msg.action + msg.data.property), msg.data.inputFor);
    text = text.replace('// [MAIN_REPLACE2]', `${content.toString()} \n // [MAIN_REPLACE2]`);
    saveScript(objScript, text, ws);
  })
}

async function updateScale(msg, ws) {
  //  // inputFor: "Cube_0" property: "0 1 2" propertyId: "scale" value: "1"
  console.log('msg scale update :', msg.data);
  const content = new CodeBuilder();
  content.addLine(` // ME START ${msg.data.inputFor} ${msg.action + msg.data.property}`);
  content.addLine(` const obj = await __waitForEditorSceneObject(app, ${JSON.stringify(msg.data.inputFor)});`);
  content.addLine(` if(obj) obj.scale[${msg.data.property}] = ${msg.data.value};`);
  content.addLine(` // ME END ${msg.data.inputFor} ${msg.action + msg.data.property}`);

  const objScript = path.join(PROJECTS_DIR, msg.projectName + "\\app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = removeSceneBlock(text, (msg.action + msg.data.property), msg.data.inputFor);
    text = text.replace('// [MAIN_REPLACE2]', `${content.toString()} \n // [MAIN_REPLACE2]`);
    saveScript(objScript, text, ws);
  })
}

async function useScale(msg, ws) {
  //  // inputFor: "Cube_0" property: "0 1 2" propertyId: "scale" value: "1"
  console.log('msg usescale update :', msg);
  const content = new CodeBuilder();
  content.addLine(` // ME START ${msg.data.inputFor} ${msg.action + msg.data.property}`);
  content.addLine(` const obj = await __waitForEditorSceneObject(app, ${JSON.stringify(msg.data.inputFor)});`);
  content.addLine(` if(obj) obj.useScale = ${msg.data.value};`);
  content.addLine(` // ME END ${msg.data.inputFor} ${msg.action + msg.data.property}`);

  const objScript = path.join(PROJECTS_DIR, msg.projectName + "\\app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = removeSceneBlock(text, (msg.action + msg.data.property), msg.data.inputFor);
    text = text.replace('// [MAIN_REPLACE2]', `${content.toString()} \n // [MAIN_REPLACE2]`);
    saveScript(objScript, text, ws);
  })
}

async function deleteSceneObject(n, ws) {
  const objScript = path.join(PROJECTS_DIR, PROJECT_NAME, "app-gen.js");
  fs.readFile(objScript).then((b) => {
    let text = b.toString("utf8");
    text = removeSceneBlock(text, n.action, n.name);
    saveScript(objScript, text, ws);
  });
}

function removeSceneBlock(text, type, objName) {
  let regex;

  if(type === 'delete-obj') {
    // match ANY block that belongs to this object
    const start = `// ME START ${objName}`;
    const end = `// ME END ${objName}`;
    regex = new RegExp(
      `${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}[^\\n]*\\s*`,
      'g'
    );
  } else {
    const start = `// ME START ${objName} ${type}`;
    const end = `// ME END ${objName} ${type}`;
    regex = new RegExp(
      `${escapeRegExp(start)}[\\s\\S]*?${escapeRegExp(end)}\\s*`,
      'g'
    );
  }

  return text.replace(regex, '');
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

async function aiGenGraphCall(msg, ws) {
  internal_navFolder({rootFolder: PUBLIC_RES, name: "textures"}, ws).then((res) => {
    let res_list_tex = res[0];
    let res_list_obj = res[1];
    let res_list_glb = res[2];
    let res_list_mp3 = res[3];
    let res_list_mp4 = res[4];
    const listOfTexs = res_list_tex.map(t => t.relativePath).join(", ");
    const listOfObjs = res_list_obj.map(t => t.relativePath).join(", ");
    const listOfGlbs = res_list_glb.map(t => t.relativePath).join(", ");
    const listOfMp3s = res_list_mp3.map(t => t.relativePath).join(", ");
    const listOfMp4s = res_list_mp4.map(t => t.relativePath).join(", ");

          console.log('msg.prompt.provider....>>>>', msg.prompt.provider)

    if(msg.prompt.provider === 'groq') {

      msg.prompt.finalSysPrompt = AvailableResources.injectResManifest(
        SYSTEM_PROMPT_MINI, listOfTexs, listOfObjs, listOfGlbs, listOfMp3s, listOfMp4s);

      matrixGroq.aiGenGraphCall(msg.prompt).then((r) => {
        console.log('GROQ service....>>>>')
        ws.send(JSON.stringify({
          ok: true,
          aiGenGraph: 'OK',
          aiGenNodes: r
        }));
      })
    } else if(msg.prompt.provider === 'google') {
      // 
      msg.prompt.finalSysPrompt = AvailableResources.injectResManifest(
        SYSTEM_PROMPT_MINI, listOfTexs, listOfObjs, listOfGlbs, listOfMp3s, listOfMp4s);
      matrixAiAnthropic.aiGenGraphCall(msg.prompt).then((r) => {
        ws.send(JSON.stringify({
          ok: true,
          aiGenGraph: 'OK',
          aiGenNodes: r
        }));
      })
    } else if(msg.prompt.provider === 'anthropic') {
      // no free quota
      msg.prompt.finalSysPrompt = AvailableResources.injectResManifest(
        SYSTEM_PROMPT_MINI, listOfTexs, listOfObjs, listOfGlbs, listOfMp3s, listOfMp4s);
      matrixAiAnthropic.aiGenGraphCall(msg.prompt).then((r) => {
        ws.send(JSON.stringify({
          ok: true,
          aiGenGraph: 'OK',
          aiGenNodes: r
        }));
      })
    } else {

      msg.prompt.finalSysPrompt = AvailableResources.injectResManifest(
        SYSTEM_PROMPT, listOfTexs, listOfObjs, listOfGlbs, listOfMp3s, listOfMp4s);
        // no free quota at the moment 
      matrixOllama.aiGenGraphCall(msg.prompt).then((r) => {
        // console.log('result from ai tool service....>>>>', res_list)
        ws.send(JSON.stringify({
          ok: true,
          aiGenGraph: 'OK',
          aiGenNodes: r
        }));
      })
    }
  });
}

async function internal_navFolder(data, ws) {
  return new Promise(async (resolve, reject) => {
    if(!data.rootFolder) {reject('no root folder'); return;}
    console.log("🔨 Building resources data ..");
    const folderTex = path.join(data.rootFolder, data.name);
    const folderAudios = path.join(data.rootFolder, "audios");
    const folderVideos = path.join(data.rootFolder, "videos");
    const folderObjs = path.join(data.rootFolder, "meshes");

    // bad but still good for lazy
    let listOfPngs2 = await getAllFilenamesFrom(folderObjs, ".png")
    let listOfwebp2 = await getAllFilenamesFrom(folderObjs, ".webp")
    let listOfjpeg2 = await getAllFilenamesFrom(folderObjs, ".jpeg")

    let listOfPngs = await getAllFilenamesFrom(folderTex, ".png");
    let listOfJpgs = await getAllFilenamesFrom(folderTex, ".jpg");
    let listOfwebp = await getAllFilenamesFrom(folderTex, ".webp");
    let listOfTexures = [...listOfJpgs, ...listOfPngs, ...listOfwebp, ...listOfPngs2, ...listOfjpeg2, listOfwebp2];

    let listOfObjs = await getAllFilenamesFrom(folderObjs, ".obj")
    let listOfGlbs = await getAllFilenamesFrom(folderObjs, ".glb")
    let listOfMp3 = await getAllFilenamesFrom(folderAudios, ".mp3")
    let listOfMp4 = await getAllFilenamesFrom(folderVideos, ".mp4")
    ws.send(JSON.stringify({
      // IMPLEMENT LATER ! on front can be used for texture drop down in fcv graph.
      listAssetsForGraph: "list-assets",
      ok: true,
      rootFolder: path.join(data.rootFolder, data.name),
      resources: {
        objs: listOfObjs.map(d => ({name: d.name, relativePath: d.relativePath})),
        textures: listOfTexures.map(d => ({name: d.name, relativePath: d.relativePath})),
        glbs: listOfGlbs.map(d => ({name: d.name, relativePath: d.relativePath})),
        mp3: listOfMp3.map(d => ({name: d.name, relativePath: d.relativePath})),
        mp4: listOfMp4.map(d => ({name: d.name, relativePath: d.relativePath})),
      }
    }));
    resolve([listOfTexures, listOfObjs, listOfGlbs, listOfMp3, listOfMp4]);
  })
}

export async function getAllFilenamesFrom(dirPath, ext) {
  let results = [];
  const list = await fs.readdir(dirPath, {withFileTypes: true});
  for(const dirent of list) {
    const fullPath = path.join(dirPath, dirent.name);
    if(dirent.isDirectory()) {
      const recursiveResults = await getAllFilenamesFrom(fullPath, ext);
      results = results.concat(recursiveResults);
    } else {
      if(path.extname(dirent.name).toLowerCase() === ext.toLowerCase()) {
        results.push({
          filename: dirent.name,
          fullpath: fullPath,
          relativePath: fullPath.split('public' + path.sep).pop().replace(/\\/g, '/')
        });
      }
    }
  }
  return results;
}
