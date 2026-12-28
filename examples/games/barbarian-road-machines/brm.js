import MatrixEngineWGPU from "../../../src/world.js";
import {downloadMeshes} from '../../../src/engine/loader-obj.js';
import {GeometryFactory} from "../../../src/engine/geometry-factory.js";
import {addRaycastsListener} from "../../../src/engine/raycast.js";
import {isMobile, PATHS, sleep} from "../../../src/engine/utils.js";
import {loadMapTrace, BRM_WORLD_CONFIG, _brmLerp, getBiomeBlend, sampleRoadCenterX, sampleRoadTangentYawDeg, sampleWorldHeight} from "./map-trace.js";
import {MobileDOM} from "../../../src/engine/cameras.js";
import {activateNet2} from "../../../src/engine/networking/net.js";
import {activatePhysicsReplication} from "../../../src/engine/networking/physics-replication.js";

var multiplayerQuery = new URLSearchParams(window.location.search);
var multiplayerIsLocal = ["localhost", "127.0.0.1"].includes(location.hostname);
var multiplayerDefaults = {
  room: multiplayerQuery.get("room") || "barbarian-road-machines",
  signalingUrl: multiplayerQuery.get("signal") || (multiplayerIsLocal ? `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.hostname}:2020` : `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}/signal`)
};
var racegame = function() {
  if (!navigator.gpu) {
    const ld = document.getElementById("hud-loading");
    if (ld) {
      ld.innerHTML = '<h1>WebGPU Required</h1><p style="max-width:340px;padding:0 16px;text-align:center;">This browser does not expose WebGPU yet. Open on Chrome/Edge for Android or a WebGPU-enabled mobile browser.</p>';
    }
    return;
  }

  const isCompactMobile = isMobile() || Math.min(window.innerWidth || 1280, window.innerHeight || 720) <= 820;
  const CULL_PRESETS = [360, 520, 760];
  let cullPresetIdx = isCompactMobile ? 0 : 1;
  const CAMERA_MODES = [
    { name: "CHASE", dist: 10.5, height: 5.2, pitch: -0.22 },
    { name: "PANORAMA", dist: 24.0, height: 14.5, pitch: -0.44 },
    { name: "HOOD", dist: -0.8, height: 2.1, pitch: -0.05 }
  ];
  let cameraModeIdx = 0;

  const raceGame = new MatrixEngineWGPU({
    canvasSize: "fullscreen",
    useAmmo: true,
    fastRender: isCompactMobile ? 0.72 : 0.9,
    MAX_SPOTLIGHTS: 2,
    GPUCullingRad: CULL_PRESETS[cullPresetIdx],
    render: "GPUInstancedDraw",
    MAX_BONES: 0,
    mainCameraParams: { noEvents: true, type: "WASD", responseCoef: 1e3, usePointerEvents: false },
    clearColor: { r: 0.24, g: 0.14, b: 0.12, a: 1 }
  }, () => {
    const hud = {
      speed: document.getElementById("hud-speed"),
      dist: document.getElementById("hud-dist"),
      cp: document.getElementById("hud-cp"),
      score: document.getElementById("hud-score"),
      biome: document.getElementById("hud-biome"),
      chunks: document.getElementById("hud-chunks"),
      streamed: document.getElementById("hud-streamed"),
      nitroFill: document.getElementById("hud-nitro-fill"),
      nitroLabel: document.getElementById("hud-nitro-label"),
      banner: document.getElementById("hud-banner"),
      cullBtn: document.getElementById("hud-cull-btn"),
      camBtn: document.getElementById("hud-cam-btn"),
      muteBtn: document.getElementById("hud-mute-btn"),
      trackBtn: document.getElementById("hud-track-btn"),
      fsBtn: document.getElementById("hud-fs-btn"),
      resetBtn: document.getElementById("hud-reset-btn"),
      autoBtn: document.getElementById("hud-auto-btn"),
      loading: document.getElementById("hud-loading")
    };
    if (hud.cullBtn) hud.cullBtn.textContent = `CULL: ${CULL_PRESETS[cullPresetIdx]}m`;

    let bannerTimer = 0;
    const showBanner = (text, ms = 1800) => {
      if (!hud.banner) return;
      hud.banner.textContent = text;
      hud.banner.classList.add("show");
      clearTimeout(bannerTimer);
      bannerTimer = setTimeout(() => hud.banner?.classList.remove("show"), ms);
    };

    const testAudio = document.createElement("audio");
    const carExt = testAudio.canPlayType('audio/ogg; codecs="vorbis"') ? "ogg" : "mp4";
    const musicTracks = [
      { name: "BLACK FLY", src: "res/audios/audionautix-black-fly.mp3" },
      { name: "HIGH TORQUE", src: "res/audios/gemini-src/high_torque.mp3" },
      { name: "WIZARD RIDER", src: "res/audios/rpg/wizard-rider.mp3" },
      { name: "OVERDRIVE", src: "res/audios/rpg/music.mp3" }
    ];
    let musicTrackIdx = 0;

    raceGame.matrixSounds.createAudio("music", musicTracks[0].src, 0);
    raceGame.matrixSounds.createAudio("engineIdle", `res/audios/car/car_idle_loop.${carExt}`, 0);
    raceGame.matrixSounds.createAudio("engineMid", `res/audios/car/car_mid_loop.${carExt}`, 0);
    raceGame.matrixSounds.createAudio("crash", `res/audios/car/crash_car_01.${carExt}`, 2);
    raceGame.matrixSounds.createAudio("startLights", `res/audios/car/start_lights.${carExt}`, 0);
    raceGame.matrixSounds.createAudio("push", "res/audios/push.mp3", 1);
    raceGame.matrixSounds.createAudio("checkpoint", "res/audios/start.mp3", 1);

    const snd = raceGame.matrixSounds.audios;
    if (snd.music) { snd.music.volume = 0.36; snd.music.loop = true; }
    if (snd.engineIdle) { snd.engineIdle.volume = 0.22; snd.engineIdle.loop = true; }
    if (snd.engineMid) { snd.engineMid.volume = 0.0; snd.engineMid.loop = true; }
    if (snd.crash) { snd.crash.volume = 0.68; }
    if (snd.startLights) { snd.startLights.volume = 0.48; }
    if (snd.push) { snd.push.volume = 0.55; }
    if (snd.checkpoint) { snd.checkpoint.volume = 0.48; }

    let audioUnlocked = false;
    let muted = false;
    const playLoopingAudio = () => {
      if (muted) return;
      ["music", "engineIdle", "engineMid"].forEach((key) => {
        const el = snd[key];
        if (el && el.paused) el.play().catch(() => {});
      });
    };
    const pauseLoopingAudio = () => {
      ["music", "engineIdle", "engineMid"].forEach((key) => {
        const el = snd[key];
        if (el && !el.paused) el.pause();
      });
    };
    const unlockAudio = () => {
      if (audioUnlocked) return;
      audioUnlocked = true;
      if (!muted) {
        playLoopingAudio();
        raceGame.matrixSounds.play("startLights");
      }
    };
    addEventListener("pointerdown", unlockAudio, { once: true });
    addEventListener("keydown", unlockAudio, { once: true });

    const setMuted = (value) => {
      muted = value;
      raceGame.matrixSounds.enabled = !muted;
      if (muted) {
        pauseLoopingAudio();
      } else {
        playLoopingAudio();
      }
      if (hud.muteBtn) hud.muteBtn.textContent = muted ? "SOUND: OFF" : "SOUND: ON";
    };

    const nextMusicTrack = () => {
      musicTrackIdx = (musicTrackIdx + 1) % musicTracks.length;
      const track = musicTracks[musicTrackIdx];
      if (snd.music) {
        snd.music.src = track.src;
        snd.music.currentTime = 0;
        if (!muted && audioUnlocked) snd.music.play().catch(() => {});
      }
      showBanner(`TRACK: ${track.name}`, 1200);
    };

    addRaycastsListener();
    raceGame.addLight();
    raceGame.addLight();
    try { raceGame.activateSunFlare({ intensity: 0.52 }); } catch (_) {}

    let prevent = false;
    addEventListener("PhysicsReady", () => {
      if (prevent === true) return;
      prevent = true;
      downloadMeshes({
        cube: "./res/meshes/blender/cube.obj",
        ball: "./res/meshes/shapes/sphere.obj",
        wheel: "./res/meshes/obj/4wdtire.obj",
        vehicle: "./res/meshes/obj/vehicle.obj",
        ramp1: "./res/meshes/env/ramp-jumpers/jumper2.obj",
        ramp2: "./res/meshes/env/ramp-jumpers/jumper1.obj"
      }, onMeshesLoaded, { scale: [1, 1, 1] });
    });

    async function onMeshesLoaded(meshes) {
      const mapInfo = await loadMapTrace(raceGame, meshes);
      const world = mapInfo.world;
      const startX = sampleRoadCenterX(-10);
      const startZ = -10;
      const vehicleSpawnY = mapInfo.spawnHeight + 3.4;

      if (hud.loading) {
        hud.loading.style.opacity = "0";
        setTimeout(() => hud.loading?.remove(), 350);
      }
      showBanner("ENDLESS HIGHWAY ONLINE — DRIVE!");

      const chassis = raceGame.addMeshObj({
        position: { x: startX, y: vehicleSpawnY - 1, z: startZ },
        scale: [2, 2, 2],
        texturesPaths: ["./res/textures/rust.jpg"],
        name: "cannon-car-chassis",
        mesh: meshes.vehicle,
        physics: { enabled: false }
      });
      const wheelMeshes = [0, 1, 2, 3].map((i) => {
        const w = raceGame.addMeshObj({
          position: { x: startX, y: vehicleSpawnY - 0.7, z: startZ },
          scale: [0.22, 0.22, 0.22],
          texturesPaths: ["./res/textures/dark-rock.webp"],
          name: "cannon-car-wheel-" + i,
          mesh: meshes.wheel,
          physics: { enabled: false }
        });
        // Jet black rubber/gear PBR tint
        if (typeof w.setupMaterialPBR === "function") {
          w.setupMaterialPBR([0.04, 0.04, 0.05, 1.0], 0.35, 0.72);
        } else if (typeof w.material?.setupMaterialPBR === "function") {
          w.material.setupMaterialPBR([0.04, 0.04, 0.05, 1.0], 0.35, 0.72);
        }
        return w;
      });

      const vehicleId = await raceGame.matrixPhysics.addVehicle(chassis, wheelMeshes, {
        name: "car",
        position: { x: startX, y: vehicleSpawnY, z: startZ },
        rotation: { x: 0, y: sampleRoadTangentYawDeg(startZ), z: 0 },
        scale: [2, 1, 3],
        mass: 1150,
        friction: 0.78,
        vehicle: {
          wheelRadius: 0.92,
          suspensionRestLength: 0.68,
          wheelConnectionY: -0.5,
          suspensionStiffness: 34,
          dampingCompression: 5.2,
          dampingRelaxation: 3.4,
          frictionSlip: 16,
          rollInfluence: 0.015,
          linearDamping: 0.08,
          angularDamping: 0.76,
          restitution: 0.04,
          maxAngularSpeed: 2.4,
          spinDamping: 0.88
        }
      });

      const keys = new Set();
      let nitro = 100;
      let score = 0;
      let checkpointsPassed = 0;
      let maxDist = 0;
      let combo = 1;
      let lastSpeedKmh = 0;
      let lastCarX = startX;
      let lastCarZ = startZ;
      let lastSampleTime = performance.now();
      let smoothCamX = startX;
      let smoothCamY = vehicleSpawnY + 5.2;
      let smoothCamZ = startZ + 10.5;
      let smoothYaw = Math.PI;
      let dirX = 0;
      let dirZ = -1;
      let lastEngine = 0;
      let lastSteering = 0;
      let lastBrake = 0;
      let boostSoundCooldown = 0;
      let hasSyncedAboveGround = false;
      let belowGroundFrames = 0;
      let lastAutoResetMs = 0;

      const resetCar = (toOrigin = false) => {
        const rz = toOrigin ? -10 : Math.min(-10, chassis.position.z);
        const rx = sampleRoadCenterX(rz);
        const ry = sampleWorldHeight(rx, rz) + 3.2;
        const yawDeg = sampleRoadTangentYawDeg(rz);
        raceGame.matrixPhysics.resetVehicle(vehicleId, { x: rx, y: ry, z: rz }, yawDeg);
        if (chassis.position && typeof chassis.position.setPosition === "function") {
          chassis.position.setPosition(rx, ry, rz);
        }
        lastCarX = rx;
        lastCarZ = rz;
        belowGroundFrames = 0;
        lastAutoResetMs = performance.now();
        if (toOrigin) {
          nitro = 100;
          score = 0;
          checkpointsPassed = 0;
          maxDist = 0;
          combo = 1;
          world.props.checkpoints.forEach((cp) => { cp.id = -1; cp.wz = 0; cp.passed = false; });
          if (!muted && audioUnlocked) raceGame.matrixSounds.play("startLights");
          showBanner("RUN RESTARTED");
        } else {
          showBanner("RECOVERED TO ROAD");
        }
      };

      let lastCrashSoundMs = 0;
      const onVehicleCrash = (e) => {
        if (muted || !audioUnlocked || e.detail?.vid !== vehicleId) return;
        const now = performance.now();
        if (now - lastCrashSoundMs < 420) return;
        lastCrashSoundMs = now;
        const intensity = Math.max(0.25, Math.min(1, Number(e.detail?.intensity) || 0.6));
        if (snd.crash) snd.crash.volume = 0.25 + intensity * 0.55;
        raceGame.matrixSounds.play("crash");
      };
      addEventListener("vehicleCrash", onVehicleCrash);

      const cycleCullDistance = () => {
        cullPresetIdx = (cullPresetIdx + 1) % CULL_PRESETS.length;
        raceGame.GPUCullingRad = CULL_PRESETS[cullPresetIdx];
        if (hud.cullBtn) hud.cullBtn.textContent = `CULL: ${raceGame.GPUCullingRad}m`;
        showBanner(`GPU CULL RANGE: ${raceGame.GPUCullingRad}m`, 1100);
      };

      const cycleCamera = () => {
        cameraModeIdx = (cameraModeIdx + 1) % CAMERA_MODES.length;
        const mode = CAMERA_MODES[cameraModeIdx];
        if (hud.camBtn) hud.camBtn.textContent = `CAM: ${mode.name}`;
        showBanner(`CAMERA: ${mode.name}`, 900);
      };

      let motionBlurScale = 1.0;
      let motionBlurUserEnabled = true;

      const onKeyDown = (e) => {
        if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) {
          e.preventDefault();
        }
        keys.add(e.code);
        if (e.repeat) return;
        if (e.code === "KeyR") resetCar(e.shiftKey);
        if (e.code === "KeyC") cycleCamera();
        if (e.code === "KeyV") cycleCullDistance();
        if (e.code === "KeyM") setMuted(!muted);
        if (e.code === "KeyN") nextMusicTrack();
        if (e.code === "KeyG") toggleGraphicsPanel();
      };
      const onKeyUp = (e) => keys.delete(e.code);
      addEventListener("keydown", onKeyDown);
      addEventListener("keyup", onKeyUp);
      addEventListener("blur", () => keys.clear());

      // Touch/click bindings for HUD and mobile pads (multi-touch safe + slide steering)
      let autoGas = false;
      const syncAutoBtn = () => {
        if (!hud.autoBtn) return;
        hud.autoBtn.classList.toggle("active", autoGas);
        hud.autoBtn.textContent = autoGas ? "AUTO: ON" : "AUTO GAS";
      };
      hud.autoBtn?.addEventListener("click", (ev) => {
        ev.preventDefault();
        unlockAudio();
        autoGas = !autoGas;
        syncAutoBtn();
        showBanner(autoGas ? "AUTO GAS ON" : "AUTO GAS OFF", 800);
      });

      const fsTarget = document.documentElement;
      const canFullscreen = Boolean(fsTarget.requestFullscreen || fsTarget.webkitRequestFullscreen);
      if (!canFullscreen && hud.fsBtn) {
        hud.fsBtn.style.display = "none";
      } else if (hud.fsBtn) {
        const updateFsLabel = () => {
          const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
          hud.fsBtn.textContent = isFs ? "EXIT FS" : "FS";
        };
        hud.fsBtn.addEventListener("click", () => {
          const isFs = Boolean(document.fullscreenElement || document.webkitFullscreenElement);
          if (isFs) {
            (document.exitFullscreen || document.webkitExitFullscreen)?.call(document)?.catch?.(() => {});
          } else {
            const req = (fsTarget.requestFullscreen || fsTarget.webkitRequestFullscreen)?.call(fsTarget);
            req?.catch?.(() => {});
          }
        });
        document.addEventListener("fullscreenchange", updateFsLabel);
        document.addEventListener("webkitfullscreenchange", updateFsLabel);
      }

      hud.resetBtn?.addEventListener("click", (e) => resetCar(e.shiftKey));
      hud.camBtn?.addEventListener("click", cycleCamera);
      hud.cullBtn?.addEventListener("click", cycleCullDistance);
      hud.muteBtn?.addEventListener("click", () => setMuted(!muted));
      hud.trackBtn?.addEventListener("click", () => { unlockAudio(); nextMusicTrack(); });

      // Reference-counted multi-touch key state so multiple fingers or slides never stick or drop
      const touchKeyPointers = new Map();
      const addTouchPointer = (code, pid, btn) => {
        let set = touchKeyPointers.get(code);
        if (!set) { set = new Set(); touchKeyPointers.set(code, set); }
        set.add(pid);
        keys.add(code);
        btn?.classList.add("active");
        if (code === "KeyS" || code === "Space") {
          if (autoGas) { autoGas = false; syncAutoBtn(); }
        }
      };
      const removeTouchPointer = (code, pid, btn) => {
        const set = touchKeyPointers.get(code);
        if (set) {
          set.delete(pid);
          if (set.size === 0) {
            keys.delete(code);
            btn?.classList.remove("active");
          }
        } else {
          keys.delete(code);
          btn?.classList.remove("active");
        }
      };

      const steerPad = document.getElementById("touch-steer-pad");
      const steerLeftBtn = document.querySelector('[data-touch-key="KeyA"]');
      const steerRightBtn = document.querySelector('[data-touch-key="KeyD"]');
      const steerActive = new Map();
      const applySteerAt = (pid, clientX) => {
        if (!steerPad) return;
        const rect = steerPad.getBoundingClientRect();
        const rel = (clientX - rect.left) / Math.max(1, rect.width);
        const target = rel < 0.48 ? "KeyA" : rel > 0.52 ? "KeyD" : null;
        const prev = steerActive.get(pid);
        if (prev === target) return;
        if (prev === "KeyA") removeTouchPointer("KeyA", pid, steerLeftBtn);
        if (prev === "KeyD") removeTouchPointer("KeyD", pid, steerRightBtn);
        if (target) {
          steerActive.set(pid, target);
          addTouchPointer(target, pid, target === "KeyA" ? steerLeftBtn : steerRightBtn);
        } else {
          steerActive.delete(pid);
        }
      };
      const clearSteerPointer = (pid) => {
        const prev = steerActive.get(pid);
        if (prev === "KeyA") removeTouchPointer("KeyA", pid, steerLeftBtn);
        if (prev === "KeyD") removeTouchPointer("KeyD", pid, steerRightBtn);
        steerActive.delete(pid);
      };
      if (steerPad) {
        steerPad.addEventListener("pointerdown", (ev) => {
          ev.preventDefault();
          unlockAudio();
          try { steerPad.setPointerCapture(ev.pointerId); } catch (_) {}
          applySteerAt(ev.pointerId, ev.clientX);
        });
        steerPad.addEventListener("pointermove", (ev) => {
          if (!steerActive.has(ev.pointerId) && ev.buttons === 0) return;
          ev.preventDefault();
          applySteerAt(ev.pointerId, ev.clientX);
        });
        steerPad.addEventListener("pointerup", (ev) => { ev.preventDefault(); clearSteerPointer(ev.pointerId); });
        steerPad.addEventListener("pointercancel", (ev) => { ev.preventDefault(); clearSteerPointer(ev.pointerId); });
        steerPad.addEventListener("lostpointercapture", (ev) => clearSteerPointer(ev.pointerId));
      }

      document.querySelectorAll("[data-touch-key]").forEach((btn) => {
        const code = btn.getAttribute("data-touch-key");
        if (steerPad && (code === "KeyA" || code === "KeyD")) return;
        const press = (ev) => {
          ev.preventDefault();
          unlockAudio();
          try { btn.setPointerCapture(ev.pointerId); } catch (_) {}
          addTouchPointer(code, ev.pointerId, btn);
        };
        const release = (ev) => {
          ev.preventDefault();
          removeTouchPointer(code, ev.pointerId, btn);
        };
        btn.addEventListener("pointerdown", press);
        btn.addEventListener("pointerup", release);
        btn.addEventListener("pointercancel", release);
        btn.addEventListener("lostpointercapture", release);
      });

      const camera = raceGame.cameras.WASD;
      camera.setPitch(CAMERA_MODES[cameraModeIdx].pitch);
      camera.setYaw(Math.PI);
      camera.setFollow(null);

      // Keep camera aspect ratio & FOV balanced across phone portrait/landscape rotations
      const syncViewportProjection = () => {
        const vw = Math.max(1, window.visualViewport?.width || window.innerWidth || 1280);
        const vh = Math.max(1, window.visualViewport?.height || window.innerHeight || 720);
        const aspect = vw / vh;
        const isPortrait = aspect < 0.9;
        const fov = isPortrait ? (Math.PI * 0.48) : (2 * Math.PI / 5);
        camera.aspect = aspect;
        camera.setProjection(fov, aspect, 1, 1000);
        if (raceGame.canvas) {
          raceGame.canvas.style.width = `${vw}px`;
          raceGame.canvas.style.height = `${vh}px`;
        }
      };
      syncViewportProjection();
      addEventListener("resize", syncViewportProjection);
      addEventListener("orientationchange", () => setTimeout(syncViewportProjection, 160));
      window.visualViewport?.addEventListener("resize", syncViewportProjection);

      let hudTick = 0;
      raceGame.autoUpdate.push({
        update: () => {
          const cx = chassis.position.x;
          const cy = chassis.position.y;
          const cz = chassis.position.z;
          if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(cz)) return;

          const nowMs = performance.now();
          const dt = Math.min(0.08, Math.max(0.008, (nowMs - lastSampleTime) * 0.001));
          lastSampleTime = nowMs;

          // Estimate vehicle forward vector from wheel positions
          const w0 = wheelMeshes[0].position;
          const w1 = wheelMeshes[1].position;
          const w2 = wheelMeshes[2].position;
          const w3 = wheelMeshes[3].position;
          if (w0 && w1 && w2 && w3 && Number.isFinite(w0.x) && Number.isFinite(w2.z)) {
            const fx = (w0.x + w1.x - w2.x - w3.x) * 0.5;
            const fz = (w0.z + w1.z - w2.z - w3.z) * 0.5;
            const lenSq = fx * fx + fz * fz;
            if (lenSq > 1e-4) {
              const inv = 1 / Math.sqrt(lenSq);
              dirX = fx * inv;
              dirZ = fz * inv;
            }
          }

          // Smooth speed measurement (km/h)
          const instSpeed = Math.hypot(cx - lastCarX, cz - lastCarZ) / dt;
          lastCarX = cx;
          lastCarZ = cz;
          lastSpeedKmh = lastSpeedKmh * 0.82 + Math.min(260, instSpeed * 3.6) * 0.18;

          // Recover automatically only after vehicle has synced above ground and stays far below it
          const groundHere = sampleWorldHeight(cx, cz);
          if (cy >= groundHere - 2.0) {
            hasSyncedAboveGround = true;
            belowGroundFrames = 0;
          } else if (hasSyncedAboveGround && cy < groundHere - 12.0 && (nowMs - lastAutoResetMs) > 2500) {
            belowGroundFrames++;
            if (belowGroundFrames >= 30) {
              resetCar(false);
            }
          } else {
            belowGroundFrames = 0;
          }

          // Drive controls (non-sticking Space brake + Shift nitro + mobile Auto Gas)
          const forward = autoGas || keys.has("KeyW") || keys.has("ArrowUp");
          const reverse = keys.has("KeyS") || keys.has("ArrowDown");
          const left = keys.has("KeyA") || keys.has("ArrowLeft");
          const right = keys.has("KeyD") || keys.has("ArrowRight");
          const braking = keys.has("Space");
          const boosting = (keys.has("ShiftLeft") || keys.has("ShiftRight")) && nitro > 2;

          let engine = reverse ? -3100 : forward ? (boosting ? 7600 : 4900) : 0;
          if (boosting && !reverse && !forward) engine = 5400;
          const steering = left ? 0.42 : right ? -0.42 : 0;
          const brake = braking ? 175 : 0;

          if (engine !== lastEngine || steering !== lastSteering || brake !== lastBrake) {
            lastEngine = engine;
            lastSteering = steering;
            lastBrake = brake;
            raceGame.matrixPhysics.vehicleControl(vehicleId, engine, steering, brake);
          }

          if (boosting && !braking) {
            nitro = Math.max(0, nitro - 28 * dt);
            const imp = 98 * dt * 60 * 0.18;
            raceGame.matrixPhysics.applyVehicleBoost(vehicleId, dirX * imp, 0, dirZ * imp, 68);
            if (boostSoundCooldown <= 0 && !muted) {
              raceGame.matrixSounds.play("push");
              boostSoundCooldown = 0.55;
            }
          } else {
            nitro = Math.min(100, nitro + (lastSpeedKmh > 25 ? 8.5 : 4.0) * dt);
          }
          if (boostSoundCooldown > 0) boostSoundCooldown -= dt;

          // Recorded engine audio crossfade + speed-linked playback rate (no procedural audio)
          if (audioUnlocked && !muted) {
            const speedNorm = Math.min(1, lastSpeedKmh / 185);
            const throttle = forward || boosting ? 1 : reverse ? 0.55 : 0;
            if (snd.engineIdle) {
              snd.engineIdle.volume = Math.max(0.04, 0.24 * (1 - speedNorm * 0.72));
              snd.engineIdle.playbackRate = 0.92 + speedNorm * 0.35;
            }
            if (snd.engineMid) {
              const targetMidVol = Math.min(0.42, 0.05 + speedNorm * 0.30 + throttle * 0.08 + (boosting ? 0.06 : 0));
              snd.engineMid.volume += (targetMidVol - snd.engineMid.volume) * 0.15;
              const targetRate = 0.85 + speedNorm * 0.82 + (boosting ? 0.18 : 0);
              snd.engineMid.playbackRate += (targetRate - snd.engineMid.playbackRate) * 0.18;
            }
          }

          // Speed-responsive Motion Blur (respects Graphics popup toggle & multiplier)
          if (raceGame.motionBlurPass && typeof raceGame.motionBlurPass.setStrength === "function") {
            raceGame.motionBlurPass.enabled = motionBlurUserEnabled;
            if (motionBlurUserEnabled) {
              const mbBase = 0.08 + (lastSpeedKmh / 160) * 0.52 + (boosting ? 0.22 : 0);
              raceGame.motionBlurPass.setStrength(Math.min(1.2, mbBase * motionBlurScale));
            }
          }

          // Smooth damped chase / panorama / hood camera
          const mode = CAMERA_MODES[cameraModeIdx];
          const speedZoom = cameraModeIdx === 0 ? Math.min(3.5, lastSpeedKmh * 0.018) : 0;
          const targetX = cx - dirX * (mode.dist + speedZoom);
          const targetY = Math.max(groundHere + 2.2, cy + mode.height);
          const targetZ = cz - dirZ * (mode.dist + speedZoom);
          const lerpRate = cameraModeIdx === 2 ? 0.55 : 0.14;
          smoothCamX += (targetX - smoothCamX) * lerpRate;
          smoothCamY += (targetY - smoothCamY) * lerpRate;
          smoothCamZ += (targetZ - smoothCamZ) * lerpRate;
          camera.setPosition(smoothCamX, smoothCamY, smoothCamZ);

          const targetYaw = Math.atan2(-dirX, -dirZ);
          let dyaw = targetYaw - smoothYaw;
          while (dyaw > Math.PI) dyaw -= Math.PI * 2;
          while (dyaw < -Math.PI) dyaw += Math.PI * 2;
          smoothYaw += dyaw * (cameraModeIdx === 2 ? 0.45 : 0.16);
          camera.setYaw(smoothYaw);
          camera.setPitch(mode.pitch);

          // Endless terrain chunk streaming + road props recycling
          world.streamAround(cx, cz);
          world.updateProps(cz);
          world.updateCullingStats(camera, raceGame.GPUCullingRad || 520);

          // Checkpoints
          for (let i = 0; i < world.props.checkpoints.length; i++) {
            const cp = world.props.checkpoints[i];
            if (!cp.passed && cz <= cp.wz + 4 && cz >= cp.wz - 14) {
              const rx = sampleRoadCenterX(cp.wz);
              if (Math.abs(cx - rx) < BRM_WORLD_CONFIG.ROAD_HALF_WIDTH + 6) {
                cp.passed = true;
                checkpointsPassed++;
                combo = Math.min(5, combo + 1);
                score += 1000 * combo;
                nitro = Math.min(100, nitro + 35);
                if (!muted) raceGame.matrixSounds.play("checkpoint");
                showBanner(`CHECKPOINT ${cp.id}  +${1000 * combo}  (+35% NITRO)`, 1500);
              }
            }
          }

          // Boost Pads
          for (let i = 0; i < world.props.boostPads.length; i++) {
            const pad = world.props.boostPads[i];
            if (pad.cooldown <= 0 && Math.abs(cx - pad.wx) < 5.2 && Math.abs(cz - pad.wz) < 8.5 && Math.abs(cy - pad.wy) < 5) {
              pad.cooldown = 45;
              nitro = Math.min(100, nitro + 50);
              score += 250;
              raceGame.matrixPhysics.applyVehicleBoost(vehicleId, dirX * 190, 12, dirZ * 190, 74);
              if (!muted) raceGame.matrixSounds.play("push");
              showBanner("TURBO PAD! +50% NITRO", 900);
            }
          }

          // Jump Ramps (physical ConvexHull slope does the lifting; slight forward kicker when driving fast)
          for (let i = 0; i < world.props.ramps.length; i++) {
            const r = world.props.ramps[i];
            if (r.cooldown <= 0 && lastSpeedKmh > 35 && Math.abs(cx - r.wx) < 5.8 && Math.abs(cz - r.wz) < 6.5 && Math.abs(cy - r.wy) < 5.5) {
              r.cooldown = 60;
              score += 400;
              raceGame.matrixPhysics.applyVehicleBoost(vehicleId, dirX * 70, 95, dirZ * 70, 78);
              if (!muted) raceGame.matrixSounds.play("push");
              showBanner("AIR JUMP! +400", 1000);
            }
          }

          // Progress score & biome sky mood
          const distNow = Math.max(0, Math.round(-cz - 10));
          if (distNow > maxDist) {
            score += (distNow - maxDist) * 2;
            maxDist = distNow;
          }
          const biome = getBiomeBlend(cz);
          if (raceGame.mainRenderPassDesc?.colorAttachments?.[0]) {
            const col = raceGame.mainRenderPassDesc.colorAttachments[0].clearValue;
            if (col) {
              col.r = _brmLerp(biome.a.sky.r, biome.b.sky.r, biome.t);
              col.g = _brmLerp(biome.a.sky.g, biome.b.sky.g, biome.t);
              col.b = _brmLerp(biome.a.sky.b, biome.b.sky.b, biome.t);
              col.a = 1;
            }
          }

          // HUD refresh ~15 Hz
          hudTick++;
          if (hudTick % 4 === 0) {
            if (hud.speed) hud.speed.textContent = String(Math.round(lastSpeedKmh));
            if (hud.dist) hud.dist.textContent = maxDist >= 1000 ? `${(maxDist / 1000).toFixed(2)} km` : `${maxDist} m`;
            if (hud.cp) hud.cp.textContent = String(checkpointsPassed);
            if (hud.score) hud.score.textContent = score.toLocaleString();
            if (hud.biome) hud.biome.textContent = biome.name;
            if (hud.chunks) hud.chunks.textContent = `${world.visibleChunks} / ${world.slots.length}`;
            if (hud.streamed) hud.streamed.textContent = `${world.culledChunks} culled • ${world.streamedCount} streamed`;
            if (hud.nitroFill) hud.nitroFill.style.width = `${Math.round(nitro)}%`;
            if (hud.nitroLabel) hud.nitroLabel.textContent = boosting ? "BOOSTING" : `${Math.round(nitro)}%`;
          }
        }
      });

      const carFollowLight = raceGame.lightContainer[0];
      if (carFollowLight) {
        carFollowLight.setIntensity(52);
        carFollowLight.setRange(185);
        carFollowLight.setColor([1.0, 0.94, 0.86]);
        carFollowLight.innerCutoff = 0.88;
        carFollowLight.outerCutoff = 0.72;
        carFollowLight.updater.push(() => {
          const p = chassis.position;
          carFollowLight.setPosition(p.x + 14, p.y + 68, p.z + 22);
          carFollowLight.setTarget(p.x + dirX * 8, p.y, p.z + dirZ * 8);
        });
      }

      const carHeadLight = raceGame.lightContainer[1];
      if (carHeadLight) {
        carHeadLight.setIntensity(30);
        carHeadLight.setRange(95);
        carHeadLight.setColor([1.0, 0.90, 0.72]);
        carHeadLight.innerCutoff = 0.90;
        carHeadLight.outerCutoff = 0.74;
        carHeadLight.updater.push(() => {
          const p = chassis.position;
          carHeadLight.setPosition(p.x + dirX * 2.4, p.y + 2.2, p.z + dirZ * 2.4);
          carHeadLight.setTarget(p.x + dirX * 28, p.y - 0.8, p.z + dirZ * 28);
        });
      }

      // Preserve optional WebRTC multiplayer panel
      const remoteCars = /* @__PURE__ */ new Map();
      const MAX_REMOTE_CARS = 8;
      let multiplayerButton;
      const setMultiplayerLabel = (text) => {
        if (multiplayerButton) multiplayerButton.textContent = text;
      };
      const safePeerId = (peerId) => String(peerId || "local").replace(/[^a-zA-Z0-9_-]/g, "_");
      const remoteSlotName = (peerId, slot) => slot === 0 ? `brm-remote-${safePeerId(peerId)}-chassis` : `brm-remote-${safePeerId(peerId)}-wheel-${slot - 1}`;
      const makeRemoteCar = (peerId) => {
        if (remoteCars.size >= MAX_REMOTE_CARS) return null;
        const remoteChassis = raceGame.addMeshObj({
          position: { x: 0, y: -1e4, z: 0 },
          scale: [2, 2, 2],
          texturesPaths: ["./res/textures/rust.jpg"],
          name: remoteSlotName(peerId, 0),
          mesh: meshes.vehicle,
          physics: { enabled: false }
        });
        remoteChassis.position.ownerPeerId = String(peerId);
        remoteChassis.position.netObject = remoteChassis.name;
        remoteChassis.position.netRole = "brm-car-root";
        const remoteWheels = [0, 1, 2, 3].map((i) => {
          const rw = raceGame.addMeshObj({
            position: { x: 0, y: -1e4, z: 0 },
            scale: [0.22, 0.22, 0.22],
            texturesPaths: ["./res/textures/dark-rock.webp"],
            name: remoteSlotName(peerId, i + 1),
            mesh: meshes.wheel,
            physics: { enabled: false }
          });
          if (typeof rw.setupMaterialPBR === "function") {
            rw.setupMaterialPBR([0.04, 0.04, 0.05, 1.0], 0.35, 0.72);
          } else if (typeof rw.material?.setupMaterialPBR === "function") {
            rw.material.setupMaterialPBR([0.04, 0.04, 0.05, 1.0], 0.35, 0.72);
          }
          return rw;
        });
        const remote = { parts: [remoteChassis, ...remoteWheels] };
        remoteCars.set(String(peerId), remote);
        return remote;
      };
      const acquireRemoteCar = (peerId) => remoteCars.get(String(peerId)) || makeRemoteCar(peerId);
      const parkRemoteCar = (peerId) => {
        const remote = remoteCars.get(String(peerId));
        if (!remote) return;
        remote.parts.forEach((part) => part.position.setPosition(0, -1e4, 0));
        raceGame.physicsReplication?.clearRemoteObject?.(remoteSlotName(peerId, 0));
      };
      const handleNetworkReady = (event) => {
        if (event.detail?.room && raceGame.net && event.detail.room !== raceGame.net.sessionName) return;
        chassis.position.netObject = null;
        setMultiplayerLabel("MP: JOINED");
      };
      const handlePeerReady = (event) => {
        const peerId = String(event.detail?.peerId || "");
        if (peerId) acquireRemoteCar(peerId);
        setMultiplayerLabel(`MP: ${raceGame.net?.getPeers?.().length || 0} PEERS`);
      };
      const handlePeerLeft = (event) => {
        parkRemoteCar(String(event.detail?.connectionId || ""));
        setMultiplayerLabel(`MP: ${raceGame.net?.getPeers?.().length || 0} PEERS`);
      };
      const handleNetworkLeft = () => {
        remoteCars.forEach((_, peerId) => parkRemoteCar(peerId));
        chassis.position.netObject = null;
        setMultiplayerLabel("MULTIPLAYER");
      };
      addEventListener("net-ready", handleNetworkReady);
      addEventListener("webrtc-peer-ready", handlePeerReady);
      addEventListener("connectionDestroyed", handlePeerLeft);
      addEventListener("net-left", handleNetworkLeft);

      multiplayerButton = document.getElementById("hud-mp-btn");
      multiplayerButton?.addEventListener("click", () => {
        const panel = document.getElementById("matrix-net");
        if (!raceGame.net) {
          raceGame.net = activateNet2({
            backend: "webrtc",
            sessionName: multiplayerDefaults.room,
            domain: location.origin,
            signalingUrl: multiplayerDefaults.signalingUrl,
            media: { audio: true, video: true }
          });
          raceGame.physicsReplication = activatePhysicsReplication(raceGame, raceGame.net, {
            interval: 80,
            replicationMode: "visual",
            messageType: "brm-car-pose",
            getPose: async (object, idx) => {
              const quaternion = await raceGame.matrixPhysics.getQuaternion(idx);
              return {
                position: { x: object.position.x, y: object.position.y, z: object.position.z },
                quaternion
              };
            },
            isReplicated: (object) => object?.name === chassis.name || object?.position?.netRole === "brm-car-root",
            ownerFor: (object, me) => object?.name === chassis.name ? me : String(object?.position?.ownerPeerId || ""),
            remoteNameFor: (object, me) => object?.name === chassis.name ? remoteSlotName(me, 0) : String(object?.position?.remoteName || "")
          });
          setMultiplayerLabel("MP PANEL");
          return;
        }
        if (panel) panel.style.display = panel.style.display === "none" ? "block" : "none";
      });

      const remoteWheelUpdater = {
        update: () => {
          const radiansPerDegree = Math.PI / 180;
          for (const remote of remoteCars.values()) {
            const root = remote.parts[0];
            const yaw = (root.rotation?.y || 0) * radiansPerDegree;
            const sinYaw = Math.sin(yaw);
            const cosYaw = Math.cos(yaw);
            const wheelOffsets = [
              { x: -1.8, z: 2.2 },
              { x: 1.8, z: 2.2 },
              { x: -1.8, z: -2.2 },
              { x: 1.8, z: -2.2 }
            ];
            remote.parts.slice(1).forEach((wheel, index) => {
              const offset = wheelOffsets[index];
              wheel.position.setPosition(
                root.position.x + offset.x * cosYaw + offset.z * sinYaw,
                root.position.y - 0.7,
                root.position.z - offset.x * sinYaw + offset.z * cosYaw
              );
            });
          }
        }
      };
      raceGame.autoUpdate.push(remoteWheelUpdater);

      raceGame.multiplayer = {
        options: { ...multiplayerDefaults },
        getPeers: () => raceGame.net?.getPeers?.() || [],
        leave: () => raceGame.net?.leaveSession?.(),
        dispose: () => {
          removeEventListener("keydown", onKeyDown);
          removeEventListener("keyup", onKeyUp);
          raceGame.physicsReplication?.dispose?.();
          raceGame.physicsReplication = null;
          removeEventListener("net-ready", handleNetworkReady);
          removeEventListener("webrtc-peer-ready", handlePeerReady);
          removeEventListener("connectionDestroyed", handlePeerLeft);
          removeEventListener("net-left", handleNetworkLeft);
          remoteCars.forEach((_, peerId) => parkRemoteCar(peerId));
          const updaterIndex = raceGame.autoUpdate.indexOf(remoteWheelUpdater);
          if (updaterIndex !== -1) raceGame.autoUpdate.splice(updaterIndex, 1);
          raceGame.net?.leaveSession?.();
        }
      };

      try {
        raceGame.activateBloomEffect();
        raceGame.bloomPass.setThreshold(0.95);
        raceGame.bloomPass.setIntensity(0.45);
        raceGame.bloomPass.setBlurRadius(1.4);
      } catch (err) {
        console.warn("Bloom disabled:", err?.message || err);
      }
      try {
        raceGame.activateMotionBlur({ strength: 0.45, samples: isCompactMobile ? 6 : 10, maxBlur: 0.026, depthTol: 3e-4 });
      } catch (err) {
        console.warn("MotionBlur disabled:", err?.message || err);
      }
      try {
        raceGame.activateGrade({
          exposure: 0.98,
          tonemap: "aces",
          saturation: 1.15,
          contrast: 1.09,
          vignette: 0.26,
          vignetteRadius: 0.88,
          vignetteSoft: 0.45,
          chromatic: 0.0016,
          grain: 0.015
        });
      } catch (err) {
        console.warn("Grade disabled:", err?.message || err);
      }
      try {
        raceGame.activateFXAA();
      } catch (err) {
        console.warn("FXAA disabled:", err?.message || err);
      }
      if (!isCompactMobile) {
        try {
          app.activateHZB();
        } catch (err) {
          console.warn("HZB/SSR skipped:", err?.message || err);
        }
      } else {
        const ssrChk = document.getElementById("gfx-ssr-on");
        if (ssrChk) ssrChk.checked = false;
      }

      // Live Graphics Options popup wiring
      const gfxPanel = document.getElementById("hud-gfx-panel");
      const gfxBtn = document.getElementById("hud-gfx-btn");
      const gfxClose = document.getElementById("gfx-close");
      function toggleGraphicsPanel(force) {
        if (!gfxPanel) return;
        const show = typeof force === "boolean" ? force : !gfxPanel.classList.contains("open");
        gfxPanel.classList.toggle("open", show);
      }
      gfxBtn?.addEventListener("click", () => toggleGraphicsPanel());
      gfxClose?.addEventListener("click", () => toggleGraphicsPanel(false));

      // About & Asset Licenses modal wiring
      const aboutBackdrop = document.getElementById("hud-about-backdrop");
      const aboutBtn = document.getElementById("hud-about-btn");
      const aboutClose = document.getElementById("about-close");
      function toggleAboutModal(force) {
        if (!aboutBackdrop) return;
        const show = typeof force === "boolean" ? force : !aboutBackdrop.classList.contains("open");
        if (show) toggleGraphicsPanel(false);
        aboutBackdrop.classList.toggle("open", show);
      }
      aboutBtn?.addEventListener("click", () => toggleAboutModal());
      aboutClose?.addEventListener("click", () => toggleAboutModal(false));
      aboutBackdrop?.addEventListener("click", (e) => {
        if (e.target === aboutBackdrop) toggleAboutModal(false);
      });
      addEventListener("keydown", (e) => {
        if (e.code === "Escape" && aboutBackdrop?.classList.contains("open")) {
          toggleAboutModal(false);
        }
      });

      const byGfx = (id) => document.getElementById(id);
      const setValLabel = (id, text) => {
        const el = byGfx(id);
        if (el) el.textContent = text;
      };

      const ensureBloomOn = () => {
        if (!raceGame.bloomPass?.enabled) {
          try { raceGame.activateBloomEffect(); } catch (_) {}
          if (raceGame.bloomPass) raceGame.bloomPass.enabled = true;
          raceGame._activeBindGroup = raceGame.bloomBindGroup;
          const bloomChk = byGfx("gfx-bloom-on");
          if (bloomChk) bloomChk.checked = true;
        }
      };

      const hexToRgb01 = (hex) => {
        const clean = String(hex || "#ffe0a6").replace("#", "");
        if (clean.length !== 6) return [1, 0.88, 0.65];
        return [
          parseInt(clean.slice(0, 2), 16) / 255,
          parseInt(clean.slice(2, 4), 16) / 255,
          parseInt(clean.slice(4, 6), 16) / 255
        ];
      };

      const loadProjTexView = async (url) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const bmp = await createImageBitmap(await res.blob());
        const tex = raceGame.device.createTexture({
          size: [bmp.width, bmp.height],
          format: "rgba8unorm",
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
        });
        raceGame.device.queue.copyExternalImageToTexture({ source: bmp }, { texture: tex }, [bmp.width, bmp.height]);
        return tex.createView();
      };

      const projTexCache = new Map();
      const getOrLoadProjTex = async (url) => {
        if (projTexCache.has(url)) return projTexCache.get(url);
        const view = await loadProjTexView(url);
        projTexCache.set(url, view);
        return view;
      };

      let volMode = "clouds";
      let cachedCloudsPass = null;
      let cachedLightPass = null;
      let cachedTexProjPass = null;
      let texProjLightIdx = 0;

      const syncVolSubPanels = (mode) => {
        const show = (id, on) => {
          const el = byGfx(id);
          if (el) el.style.display = on ? "block" : "none";
        };
        show("gfx-sub-clouds", mode === "clouds");
        show("gfx-sub-light", mode === "light");
        show("gfx-sub-texproj", mode === "texproj");
      };

      const applyTexProjTexture = async (url) => {
        if (!cachedTexProjPass || !url) return;
        try {
          const view = await getOrLoadProjTex(url);
          const light = raceGame.lightContainer[texProjLightIdx] || raceGame.lightContainer[0];
          cachedTexProjPass.setProjectionTexture(view, light?.viewProjMatrix);
        } catch (err) {
          console.warn("Projection texture load failed:", err?.message || err);
          showBanner("PROJ TEX LOAD FAILED", 1100);
        }
      };

      const applyVolumetricMode = (mode, silent = false) => {
        volMode = mode;
        const btns = {
          off: byGfx("gfx-vol-off"),
          clouds: byGfx("gfx-vol-clouds"),
          light: byGfx("gfx-vol-light"),
          texproj: byGfx("gfx-vol-texproj")
        };
        Object.values(btns).forEach((b) => b?.classList.remove("active"));
        btns[mode]?.classList.add("active");
        syncVolSubPanels(mode);

        if (mode === "off") {
          if (raceGame.volumetricPass) raceGame.volumetricPass.enabled = false;
          raceGame.bloomPass?._invalidateSceneBindGroups?.(raceGame.sceneTextureView);
          return;
        }
        ensureBloomOn();

        if (mode === "clouds") {
          try {
            if (!cachedCloudsPass) {
              if (raceGame.volumetricPass) raceGame.volumetricPass.enabled = false;
              const base = parseFloat(byGfx("gfx-cloud-base")?.value || "24");
              const top = Math.max(base + 4, parseFloat(byGfx("gfx-cloud-top")?.value || "58"));
              raceGame.activateVolumetricClouds({
                qualityScale: isCompactMobile ? 0.28 : 0.35,
                coverage: parseFloat(byGfx("gfx-cloud-cov")?.value || "0.58"),
                cloudBase: base,
                cloudTop: top,
                noiseScale: parseFloat(byGfx("gfx-cloud-noise")?.value || "0.035"),
                windSpeed: parseFloat(byGfx("gfx-cloud-wind")?.value || "0.8"),
                steps: parseInt(byGfx("gfx-cloud-steps")?.value || (isCompactMobile ? "16" : "24"), 10),
                scatterStrength: parseFloat(byGfx("gfx-cloud-scatter")?.value || "1.2")
              });
              cachedCloudsPass = raceGame.volumetricPass;
              cachedCloudsPass?.setDensity?.(parseFloat(byGfx("gfx-cloud-density")?.value || "0.03"));
            } else {
              raceGame.volumetricPass = cachedCloudsPass;
              raceGame.volumetricPass.enabled = true;
              raceGame.bloomPass?._invalidateSceneBindGroups?.(cachedCloudsPass.getOutputView());
            }
            if (!silent) showBanner("VOLUMETRIC CLOUDS ON", 1100);
          } catch (err) {
            console.warn("Volumetric Clouds failed:", err?.message || err);
            if (!silent) showBanner("CLOUDS UNAVAILABLE", 1100);
          }
        } else if (mode === "light") {
          try {
            if (!cachedLightPass) {
              if (raceGame.volumetricPass) raceGame.volumetricPass.enabled = false;
              raceGame.activateVolumetricEffect({
                density: parseFloat(byGfx("gfx-vl-density")?.value || "0.03"),
                steps: parseInt(byGfx("gfx-vl-steps")?.value || (isCompactMobile ? "16" : "32"), 10),
                scatterStrength: parseFloat(byGfx("gfx-vl-scatter")?.value || "1.2"),
                heightFalloff: parseFloat(byGfx("gfx-vl-falloff")?.value || "0.08"),
                range: parseFloat(byGfx("gfx-vl-range")?.value || "70"),
                lightColor: hexToRgb01(byGfx("gfx-vl-color")?.value || "#ffe0a6")
              });
              cachedLightPass = raceGame.volumetricPass;
              cachedLightPass?.setRange?.(parseFloat(byGfx("gfx-vl-range")?.value || "70"));
            } else {
              raceGame.volumetricPass = cachedLightPass;
              raceGame.volumetricPass.enabled = true;
              raceGame.bloomPass?._invalidateSceneBindGroups?.(cachedLightPass.compositeOutputTexView);
            }
            if (!silent) showBanner("VOLUMETRIC LIGHT ON", 1100);
          } catch (err) {
            console.warn("Volumetric Light failed:", err?.message || err);
            if (!silent) showBanner("VOLUMETRIC LIGHT UNAVAILABLE", 1100);
          }
        } else if (mode === "texproj") {
          try {
            if (!cachedTexProjPass) {
              if (raceGame.volumetricPass) raceGame.volumetricPass.enabled = false;
              raceGame.activateVolumetricTexProj({
                qualityScale: isCompactMobile ? 0.45 : 0.75,
                density: parseFloat(byGfx("gfx-tp-density")?.value || "0.045"),
                steps: parseInt(byGfx("gfx-tp-steps")?.value || (isCompactMobile ? "16" : "28"), 10),
                scatterStrength: parseFloat(byGfx("gfx-tp-scatter")?.value || "1.3"),
                heightFalloff: parseFloat(byGfx("gfx-tp-falloff")?.value || "0.08"),
                range: parseFloat(byGfx("gfx-tp-range")?.value || "95"),
                temporalBlend: parseFloat(byGfx("gfx-tp-tblend")?.value || "0.75"),
                useTemporalReprojection: Boolean(byGfx("gfx-tp-temporal")?.checked ?? true),
                useTextureProjection: true,
                textureProjectionIntensity: parseFloat(byGfx("gfx-tp-intensity")?.value || "1.35"),
                projectionMode: parseInt(byGfx("gfx-tp-mode")?.value || "1", 10),
                lightColor: hexToRgb01(byGfx("gfx-tp-color")?.value || "#ffd899")
              });
              cachedTexProjPass = raceGame.volumetricPass;
              applyTexProjTexture(byGfx("gfx-tp-tex")?.value || "res/textures/shooter/hang3d.png");
            } else {
              raceGame.volumetricPass = cachedTexProjPass;
              raceGame.volumetricPass.enabled = true;
              raceGame.bloomPass?._invalidateSceneBindGroups?.(cachedTexProjPass.compositeOutputTexView);
            }
            if (!silent) showBanner("VOLUMETRIC TEX PROJ ON", 1100);
          } catch (err) {
            console.warn("Volumetric TexProj failed:", err?.message || err);
            if (!silent) showBanner("TEX PROJ UNAVAILABLE", 1100);
          }
        }
      };

      // Keep projected light texture matrix synced to the moving car spotlight
      raceGame.autoUpdate.push({
        update: () => {
          if (volMode === "texproj" && cachedTexProjPass?.enabled) {
            const light = raceGame.lightContainer[texProjLightIdx] || raceGame.lightContainer[0];
            if (light?.viewProjMatrix) {
              cachedTexProjPass.setProjectionMatrix(light.viewProjMatrix);
            }
          }
        }
      });

      byGfx("gfx-vol-off")?.addEventListener("click", () => applyVolumetricMode("off"));
      byGfx("gfx-vol-clouds")?.addEventListener("click", () => applyVolumetricMode("clouds"));
      byGfx("gfx-vol-light")?.addEventListener("click", () => applyVolumetricMode("light"));
      byGfx("gfx-vol-texproj")?.addEventListener("click", () => applyVolumetricMode("texproj"));

      // Clouds dedicated params
      byGfx("gfx-cloud-cov")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-cloud-cov-val", v.toFixed(2));
        cachedCloudsPass?.setCoverage?.(v);
      });
      byGfx("gfx-cloud-density")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-cloud-density-val", v.toFixed(3));
        cachedCloudsPass?.setDensity?.(v);
      });
      byGfx("gfx-cloud-wind")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-cloud-wind-val", v.toFixed(2));
        cachedCloudsPass?.setWindSpeed?.(v);
      });
      byGfx("gfx-cloud-scatter")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-cloud-scatter-val", v.toFixed(2));
        cachedCloudsPass?.setScattering?.(v);
      });
      const updateCloudLayer = () => {
        const base = parseFloat(byGfx("gfx-cloud-base")?.value || "24");
        const top = Math.max(base + 4, parseFloat(byGfx("gfx-cloud-top")?.value || "58"));
        setValLabel("gfx-cloud-base-val", String(Math.round(base)));
        setValLabel("gfx-cloud-top-val", String(Math.round(top)));
        cachedCloudsPass?.setCloudLayer?.(base, top);
      };
      byGfx("gfx-cloud-base")?.addEventListener("input", updateCloudLayer);
      byGfx("gfx-cloud-top")?.addEventListener("input", updateCloudLayer);
      byGfx("gfx-cloud-noise")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-cloud-noise-val", v.toFixed(3));
        cachedCloudsPass?.setNoiseScale?.(v);
      });
      byGfx("gfx-cloud-steps")?.addEventListener("input", (e) => {
        const v = parseInt(e.target.value, 10);
        setValLabel("gfx-cloud-steps-val", String(v));
        cachedCloudsPass?.setSteps?.(v);
      });

      // Volumetric Light dedicated params
      byGfx("gfx-vl-density")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-vl-density-val", v.toFixed(3));
        cachedLightPass?.setDensity?.(v);
      });
      byGfx("gfx-vl-scatter")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-vl-scatter-val", v.toFixed(2));
        cachedLightPass?.setScatterStrength?.(v);
      });
      byGfx("gfx-vl-falloff")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-vl-falloff-val", v.toFixed(3));
        cachedLightPass?.setHeightFalloff?.(v);
      });
      byGfx("gfx-vl-range")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-vl-range-val", String(Math.round(v)));
        cachedLightPass?.setRange?.(v);
      });
      byGfx("gfx-vl-steps")?.addEventListener("input", (e) => {
        const v = parseInt(e.target.value, 10);
        setValLabel("gfx-vl-steps-val", String(v));
        cachedLightPass?.setSteps?.(v);
      });
      byGfx("gfx-vl-color")?.addEventListener("input", (e) => {
        const [r, g, b] = hexToRgb01(e.target.value);
        cachedLightPass?.setLightColor?.(r, g, b);
      });

      // Volumetric Light Texture Projection dedicated params
      byGfx("gfx-tp-tex")?.addEventListener("change", (e) => {
        applyTexProjTexture(e.target.value);
      });
      byGfx("gfx-tp-light")?.addEventListener("change", (e) => {
        texProjLightIdx = parseInt(e.target.value, 10) || 0;
        const light = raceGame.lightContainer[texProjLightIdx] || raceGame.lightContainer[0];
        if (cachedTexProjPass && light?.viewProjMatrix) {
          cachedTexProjPass.setProjectionMatrix(light.viewProjMatrix);
        }
      });
      byGfx("gfx-tp-mode")?.addEventListener("change", (e) => {
        const m = parseInt(e.target.value, 10);
        cachedTexProjPass?.setProjectionEffect?.(m);
      });
      byGfx("gfx-tp-intensity")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-tp-intensity-val", v.toFixed(2));
        cachedTexProjPass?.setTextureProjectionIntensity?.(v);
      });
      byGfx("gfx-tp-density")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-tp-density-val", v.toFixed(3));
        cachedTexProjPass?.setDensity?.(v);
      });
      byGfx("gfx-tp-scatter")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-tp-scatter-val", v.toFixed(2));
        cachedTexProjPass?.setScatterStrength?.(v);
      });
      byGfx("gfx-tp-falloff")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-tp-falloff-val", v.toFixed(3));
        cachedTexProjPass?.setHeightFalloff?.(v);
      });
      byGfx("gfx-tp-range")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-tp-range-val", String(Math.round(v)));
        cachedTexProjPass?.setRange?.(v);
      });
      byGfx("gfx-tp-steps")?.addEventListener("input", (e) => {
        const v = parseInt(e.target.value, 10);
        setValLabel("gfx-tp-steps-val", String(v));
        cachedTexProjPass?.setSteps?.(v);
      });
      byGfx("gfx-tp-tblend")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-tp-tblend-val", v.toFixed(2));
        cachedTexProjPass?.setTemporalBlend?.(v);
      });
      byGfx("gfx-tp-temporal")?.addEventListener("change", (e) => {
        cachedTexProjPass?.setTemporal?.(e.target.checked);
      });
      byGfx("gfx-tp-color")?.addEventListener("input", (e) => {
        const [r, g, b] = hexToRgb01(e.target.value);
        cachedTexProjPass?.setLightColor?.(r, g, b);
      });

      // Bloom controls
      byGfx("gfx-bloom-on")?.addEventListener("change", (e) => {
        const on = e.target.checked;
        if (on) {
          ensureBloomOn();
        } else {
          if (volMode !== "off") applyVolumetricMode("off", true);
          if (raceGame.bloomPass) raceGame.bloomPass.enabled = false;
          raceGame._activeBindGroup = raceGame.noBloomBindGroup;
        }
      });
      byGfx("gfx-bloom-int")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-bloom-int-val", v.toFixed(2));
        raceGame.bloomPass?.setIntensity?.(v);
      });
      byGfx("gfx-bloom-thr")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-bloom-thr-val", v.toFixed(2));
        raceGame.bloomPass?.setThreshold?.(v);
      });
      byGfx("gfx-bloom-blur")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-bloom-blur-val", v.toFixed(2));
        raceGame.bloomPass?.setBlurRadius?.(v);
      });

      // Grade controls
      byGfx("gfx-grade-on")?.addEventListener("change", (e) => {
        if (raceGame.gradePass) raceGame.gradePass.enabled = e.target.checked;
      });
      byGfx("gfx-tonemap")?.addEventListener("change", (e) => {
        raceGame.gradePass?.setTonemap?.(e.target.value);
      });
      byGfx("gfx-exposure")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-exposure-val", v.toFixed(2));
        raceGame.gradePass?.setExposure?.(v);
      });
      byGfx("gfx-sat")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-sat-val", v.toFixed(2));
        raceGame.gradePass?.setSaturation?.(v);
      });
      byGfx("gfx-con")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-con-val", v.toFixed(2));
        raceGame.gradePass?.setContrast?.(v);
      });
      byGfx("gfx-vig")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-vig-val", v.toFixed(2));
        raceGame.gradePass?.setVignette?.(v);
      });
      byGfx("gfx-chr")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-chr-val", v.toFixed(4));
        raceGame.gradePass?.setChromatic?.(v);
      });
      byGfx("gfx-grain")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-grain-val", v.toFixed(3));
        raceGame.gradePass?.setGrain?.(v);
      });

      // FX & Reflections controls
      byGfx("gfx-mb-on")?.addEventListener("change", (e) => {
        motionBlurUserEnabled = e.target.checked;
        if (raceGame.motionBlurPass) raceGame.motionBlurPass.enabled = motionBlurUserEnabled;
      });
      byGfx("gfx-mb-scale")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        motionBlurScale = v;
        setValLabel("gfx-mb-scale-val", v.toFixed(2) + "x");
      });
      byGfx("gfx-fxaa-on")?.addEventListener("change", (e) => {
        if (raceGame.fxaaPass) raceGame.fxaaPass.enabled = e.target.checked;
      });
      byGfx("gfx-flare-on")?.addEventListener("change", (e) => {
        if (raceGame.sunFlarePass) raceGame.sunFlarePass.enabled = e.target.checked;
      });
      byGfx("gfx-flare-int")?.addEventListener("input", (e) => {
        const v = parseFloat(e.target.value);
        setValLabel("gfx-flare-int-val", v.toFixed(2));
        raceGame.sunFlarePass?.setIntensity?.(v);
      });
      byGfx("gfx-ssr-on")?.addEventListener("change", (e) => {
        if (e.target.checked && typeof raceGame.ssrPass?.render !== "function") {
          try { raceGame.activateHZB?.(); } catch (err) {
            console.warn("HZB/SSR skipped:", err?.message || err);
            e.target.checked = false;
            return;
          }
        }
        if (raceGame.ssrPass) raceGame.ssrPass.enabled = e.target.checked;
      });

      // Sync mobile default cloud steps label before enabling clouds by default
      if (isCompactMobile) {
        const stEl = byGfx("gfx-cloud-steps");
        if (stEl) stEl.value = "16";
        setValLabel("gfx-cloud-steps-val", "16");
        const vlStEl = byGfx("gfx-vl-steps");
        if (vlStEl) vlStEl.value = "16";
        setValLabel("gfx-vl-steps-val", "16");
        const tpStEl = byGfx("gfx-tp-steps");
        if (tpStEl) tpStEl.value = "16";
        setValLabel("gfx-tp-steps-val", "16");
      }

      // Reset Graphics to defaults (Clouds ON by default)
      byGfx("gfx-reset")?.addEventListener("click", () => {
        const setInput = (id, val) => {
          const el = byGfx(id);
          if (!el) return;
          if (el.type === "checkbox") {
            el.checked = Boolean(val);
            el.dispatchEvent(new Event("change"));
          } else {
            el.value = String(val);
            el.dispatchEvent(new Event(el.tagName === "SELECT" ? "change" : "input"));
          }
        };
        setInput("gfx-bloom-on", true);
        setInput("gfx-bloom-int", 0.45);
        setInput("gfx-bloom-thr", 0.95);
        setInput("gfx-bloom-blur", 1.4);
        setInput("gfx-cloud-cov", 0.58);
        setInput("gfx-cloud-density", 0.03);
        setInput("gfx-cloud-wind", 0.8);
        setInput("gfx-cloud-scatter", 1.2);
        setInput("gfx-cloud-base", 24);
        setInput("gfx-cloud-top", 58);
        setInput("gfx-cloud-noise", 0.035);
        setInput("gfx-cloud-steps", isCompactMobile ? 16 : 24);
        setInput("gfx-vl-density", 0.03);
        setInput("gfx-vl-scatter", 1.2);
        setInput("gfx-vl-falloff", 0.08);
        setInput("gfx-vl-range", 70);
        setInput("gfx-vl-steps", isCompactMobile ? 16 : 32);
        setInput("gfx-vl-color", "#ffe0a6");
        setInput("gfx-tp-tex", "res/textures/shooter/hang3d.png");
        setInput("gfx-tp-light", "0");
        setInput("gfx-tp-mode", "1");
        setInput("gfx-tp-intensity", 1.35);
        setInput("gfx-tp-density", 0.045);
        setInput("gfx-tp-scatter", 1.3);
        setInput("gfx-tp-falloff", 0.08);
        setInput("gfx-tp-range", 95);
        setInput("gfx-tp-steps", isCompactMobile ? 16 : 28);
        setInput("gfx-tp-tblend", 0.75);
        setInput("gfx-tp-temporal", true);
        setInput("gfx-tp-color", "#ffd899");
        setInput("gfx-grade-on", true);
        setInput("gfx-tonemap", "aces");
        setInput("gfx-exposure", 0.98);
        setInput("gfx-sat", 1.15);
        setInput("gfx-con", 1.09);
        setInput("gfx-vig", 0.26);
        setInput("gfx-chr", 0.0016);
        setInput("gfx-grain", 0.015);
        setInput("gfx-mb-on", true);
        setInput("gfx-mb-scale", 1.0);
        setInput("gfx-fxaa-on", true);
        setInput("gfx-flare-on", true);
        setInput("gfx-flare-int", 0.52);
        setInput("gfx-ssr-on", !isCompactMobile);
        applyVolumetricMode("clouds", true);
        showBanner("GRAPHICS RESET", 900);
      });

      // Enable Volumetric Clouds by default on startup
      applyVolumetricMode("clouds", true);

      raceGame.endlessWorld = world;
    }
  });
  window.app = raceGame;
};
racegame();
export {
  racegame
};
