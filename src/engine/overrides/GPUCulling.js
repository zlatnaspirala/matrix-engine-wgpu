import {mat4, vec3} from "wgpu-matrix";
import {LOG_WARN} from "../utils";
import {updateConservativeInstanceBounds} from "../indirect-core.js";

export async function GPUIndirectDraws() {
  const now2 = performance.now();
  this.now = now2 * 0.001;
  this.autoUpdate.forEach((_) => _.update(this.now));
  const camera = this.getCamera();
  requestAnimationFrame(this.frame);
  try {
    let commandEncoder = this.device.createCommandEncoder();
    // PHYSICS&LIGHTS
    if(this.matrixPhysics) this.matrixPhysics.updatePhysics();
    this.updateLights();
    // SHADOWS
    this._sceneData[44] = (performance.now() - this.startTime) / 1000;
    this.device.queue.writeBuffer(this.globalSceneUniformBuffer, 0, this._sceneData.buffer, this._sceneData.byteOffset, this._sceneData.byteLength);

    if(camera._digital) {camera._applyDigitalMovement(this.now);}
    if(camera._dirtyAngle || camera._dirty) {
      camera.update();
      this.getTransformationMatrix(camera, now2);
    }

    for(let i = 0;i < this.lightContainer.length;i++) {
      const light = this.lightContainer[i];
      const p = commandEncoder.beginRenderPass(this._shadowPassDescs[i]);
      if(this.shadowBuckets.default.length) {
        p.setPipeline(light.shadowPipeline);
        for(let m of this.shadowBuckets.default) {
          p.setBindGroup(0, light.getShadowBindGroup(m));
          p.setBindGroup(1, m.modelBindGroup);
          m.drawShadows(p, light);
        }
      }
      if(this.shadowBuckets.instanced.length) {
        p.setPipeline(light.shadowPipelineInstanced);
        for(let m of this.shadowBuckets.instanced) {
          p.setBindGroup(0, light.getShadowBindGroup(m));
          p.setBindGroup(1, m.modelBindGroup);
          m.drawShadows(p, light);
        }
      }
      if(this.shadowBuckets.procedural.length) {
        p.setPipeline(light.shadowPipelineMorph);
        for(let m of this.shadowBuckets.procedural) {
          p.setBindGroup(0, light.getShadowBindGroup(m));
          p.setBindGroup(1, m.modelBindGroup);
          m.drawShadows(p, light);
        }
      }
      p.end();
    }
    //PER MESH
    const len = this.mainRenderBundle.length;
    let drawCount = 0;
    for(let i = 0;i < len;i++) {
      const mesh = this.mainRenderBundle[i];
      mesh.updateInstanceData?.(mesh.modelMatrix);
      if(mesh.vertexAnim?.active) mesh.updateTime(this.now);
      mesh.position.update();
      mesh.updateModelUniformBuffer(i);
      if(mesh.updateMorphAnimation) mesh.updateMorphAnimation(this.now);
      if(mesh.update) mesh.update(now2);
      // chatgpt SUGGESTION START
      if(mesh.isVideo) mesh.updateVideoTexture();
      // chatgpt SUGGESTION end
      if(mesh.sourceCanvas) mesh.updateCanvasInlineTexture();
      if(mesh.effects) {
        for(const effectName in mesh.effects) {
          const effect = mesh.effects[effectName];
          effect.simulate?.(commandEncoder);
        }
      }

      const drawIndex = this.indirectManager.meshToIndexMap.get(mesh.name) ?? mesh.indirectDrawIndex ?? i;
      if(drawIndex >= this.computeCulling.maxDrawCalls) continue;
      const instanceCount = mesh.instanceCount || 1;
      mesh.updateBoundingSphere?.();
      let center, radius = mesh.boundingSphere?.radius || 1.0;
      const instanceData = mesh.instanceData;
      const stride = mesh.floatsPerInstance || 20;
      if(instanceData && instanceCount >= 1 && instanceData.length >= instanceCount * stride) {
        const bounds = mesh._indirectCullingBounds ??= {center: new Float32Array(3), radius: 0};
        updateConservativeInstanceBounds(instanceData, instanceCount, stride, mesh.boundingSphere?.radius || 1.0, bounds);
        center = bounds.center;
        radius = bounds.radius;
      } else {
        const matrix = mesh.modelMatrix || mesh._modelMatrix;
        const offY = mesh._cullCenterOffsetY || 0;
        center = matrix ? [matrix[12], matrix[13] + offY, matrix[14]] : [mesh.position?.x ?? 0, (mesh.position?.y ?? 0) + offY, mesh.position?.z ?? 0];
      }
      this.computeCulling.setMeshDrawCommand(drawIndex, mesh.indexCount, instanceCount);
      this.computeCulling.updateInstance(drawIndex, center, radius, drawIndex);
      drawCount = Math.max(drawCount, drawIndex + 1);
    }

    this.computeCulling.flushIndirectBuffer();
    this.computeCulling.flushInstances(drawCount);
    await this.computeCulling.execute(commandEncoder, camera.view, camera.projectionMatrix, camera.position, drawCount, this.GPUCullingRad ?? 500.0);
    this.mainRenderPassDesc.colorAttachments[0].view = this.sceneTextureView;
    let pass = commandEncoder.beginRenderPass(this.mainRenderPassDesc);
    pass.setBindGroup(0, this.sceneBindGroup);
    const indirectBuffer = this.computeCulling.getIndirectBuffer();

    for(const [pipeline, meshes] of this.opaqueBuckets) {
      pass.setPipeline(pipeline);
      let l = null;
      for(const mesh of meshes) {
        // chatgpt SUGGESTION START
        if(mesh.isVideo && !mesh.videoFrameReady) continue;
        // chatgpt SUGGESTION end
        if(mesh.materialBindGroup !== l) {
          pass.setBindGroup(1, mesh.materialBindGroup);
          l = mesh.materialBindGroup;
        }
        pass.setBindGroup(2, mesh.modelBindGroup);
        if(mesh.material.type === "mirror") pass.setBindGroup(3, mesh.mirrorBindGroup);
        if(mesh.material.type === "water") pass.setBindGroup(3, mesh.waterBindGroup);
        const drawIndex = this.indirectManager.meshToIndexMap.get(mesh.name) ?? mesh.indirectDrawIndex;
        if(drawIndex == null || drawIndex >= this.computeCulling.maxDrawCalls) continue;
        const indirectOffset = drawIndex * 20;
        mesh.drawElementsIndirect(pass, indirectBuffer, indirectOffset);
      }
    }

    for(const [pipeline, meshes] of this.transparentBuckets) {
      pass.setPipeline(pipeline);
      for(const mesh of meshes) {
        if(mesh.isVideo && !mesh.videoFrameReady) continue;
        pass.setBindGroup(1, mesh.materialBindGroup);
        pass.setBindGroup(2, mesh.modelBindGroup);
        if(mesh.material.type === "mirror") pass.setBindGroup(3, mesh.mirrorBindGroup);
        if(mesh.material.type === "water") pass.setBindGroup(3, mesh.waterBindGroup);
        const drawIndex = this.indirectManager.meshToIndexMap.get(mesh.name) ?? mesh.indirectDrawIndex;
        if(drawIndex == null || drawIndex >= this.computeCulling.maxDrawCalls) continue;
        const indirectOffset = drawIndex * 20;
        mesh.drawElementsIndirect(pass, indirectBuffer, indirectOffset);
      }
    }

    for(const pile of this.effectsByType.values()) {
      if(pile.length === 0) continue;
      if(pile[0].effect.constructor.managesRenderPipeline === true) {
        for(const {effect, mesh} of pile) {
          if(effect.enabled === false) continue;
          if(effect.updateInstanceData) effect.updateInstanceData(mesh.modelMatrix);
          effect.render(pass, mesh, camera.VP);
        }
        continue;
      }
      pass.setPipeline(pile[0].effect.pipeline);
      for(const {effect, mesh} of pile) {
        if(effect.enabled === false) continue;
        if(effect.updateInstanceData) effect.updateInstanceData(mesh.modelMatrix);
        effect.render(pass, mesh, camera.VP, 0.016);
      }
    }
    pass.end();

    if(this.ssrPass.enabled === true) {
      mat4.invert(camera.VP, this._invViewProj);
      this.ssrPass.updateConfig(this._invViewProj, camera.projectionMatrix);
      this.ssrPass.render(commandEncoder, {
        sceneTextureView: this.sceneTextureView,
        normalTextureView: this.normalTextureView,
        mainDepthView: this.mainDepthView,
        mainDepthTexture: this.mainDepthTexture,
        worldPosTextureView: this.worldPosTextureView
      });
    }

    if(this.volumetricPass.enabled === true) {
      if(this.ssrPass.enabled === false) mat4.invert(camera.VP, this._invViewProj);
      this._volumetricUniforms.invViewProjectionMatrix = this._invViewProj;
      for(let i = 0;i < this.lightContainer.length;i++) {
        const light = this.lightContainer[i];
        this._volumetricLightUniforms.viewProjectionMatrix = light.viewProjMatrix;
        this._volumetricLightUniforms.direction = light.direction;
        this.volumetricPass.render(commandEncoder,
          this.sceneTextureView,
          this.mainDepthView,
          this.shadowArrayView,
          this._volumetricUniforms,
          this._volumetricLightUniforms
        );
      }
    }

    const canvasTexture = this.context.getCurrentTexture();
    if(this._lastCanvasTex !== canvasTexture) {
      this._lastCanvasTex = canvasTexture;
      this._canvasView = canvasTexture.createView();
    }
    if(this.bloomPass.enabled === true) this.bloomPass.render(commandEncoder, this._bloomOutputView);
    this.finalPS.colorAttachments[0].view = this._canvasView;
    if(this.fxaaPass.enabled === true) {
      const hdrView = this.bloomPass.enabled ? this._bloomOutputView : this.sceneTextureView;
      const ssrView = this.ssrPass.enabled ? this.ssrPass.ssrOutputView : this._dummySSRView;
      this.fxaaPass.render(commandEncoder, hdrView, ssrView, this._canvasView);
    } else {
      pass = commandEncoder.beginRenderPass(this.finalPS);
      pass.setPipeline(this.presentPipeline);
      pass.setBindGroup(0, this._activeBindGroup);
      pass.draw(6);
      pass.end();
    }
    this.submitQueue[0] = commandEncoder.finish();
    this.device.queue.submit(this.submitQueue);
    if(this.collisionSystem) this.collisionSystem.update();
    // this.graphUpdate(this.now);
    // this.blendQueue.length = 0;
  } catch(err) {
    if(this.logLoopError) console.log(`%cLoop(warn): ${err} Info: ${err.stack}`, LOG_WARN);
  }
}