// WRISTWITCH v1 — reusable Three.js WebXR controller and wearable panel layer.
// The application owns its panel texture and controls. This module owns XR input.
export function createWristwitch(THREE, {renderer, scene, camera, panel, getCells, redraw,
  onToolStart=()=>{}, onToolEnd=()=>{}, onMenuOpen=()=>{}, onReset=()=>{},
  menuHand='left', width=.52, height=.52, moveSpeed=1.35, snapAngle=Math.PI/6,
  bounds=12, textureWidth=768, textureHeight=768}){
  const rig=new THREE.Group(); scene.add(rig); rig.add(camera);
  const controllers=[], grips=[];
  const head=new THREE.Vector3(), wrist=new THREE.Vector3(), target=new THREE.Vector3(),
    dir=new THREE.Vector3(), right=new THREE.Vector3(), tip=new THREE.Vector3(),
    local=new THREE.Vector3(), origin=new THREE.Vector3(), q=new THREE.Quaternion(),
    pivot=new THREE.Vector3(), offset=new THREE.Vector3(), yAxis=new THREE.Vector3(0,1,0);
  const ray=new THREE.Raycaster();
  let opened=false,pinned=false,raised=false,manualHidden=false,latched=false,hover=null,
    lastTime=0,turnReady=true,homeDown=false,lastTap=-Infinity,activeTool=null,dragHand=null,menuScale=1;
  const dragOffset=new THREE.Vector3();
  panel.visible=false; panel.material.fog=false; panel.material.depthWrite=false;
  // Panel is in the scene, never in a reflected/artwork group.
  const hoverMesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1),
    new THREE.MeshBasicMaterial({color:0x70ffd9,transparent:true,opacity:.24,depthTest:false,depthWrite:false,fog:false,side:THREE.DoubleSide}));
  hoverMesh.position.z=.002; hoverMesh.renderOrder=panel.renderOrder+1; hoverMesh.visible=false;panel.add(hoverMesh);
  function byHand(hand){return controllers.find(c=>c.userData.source?.handedness===hand&&c.userData.connected);}
  const opposite=()=>menuHand==='left'?'right':'left';
  function stopTool(){if(activeTool){const c=activeTool;activeTool=null;onToolEnd(c);}}
  function setOpen(value){if(opened===value)return;opened=value;panel.visible=value;latched=false;hover=null;hoverMesh.visible=false;
    if(value){stopTool();onMenuOpen();redraw();}else {pinned=false;dragHand=null;}}
  function toggle(){dragHand=null;if(pinned){pinned=false;setOpen(true);positionPanel();return;}manualHidden=opened;setOpen(!opened);if(opened)positionPanel();}
  function pin(){dragHand=null;if(!opened){manualHidden=false;setOpen(true);positionPanel();}pinned=!pinned;}
  function haptic(c){try{const g=c.userData.source?.gamepad;const a=g?.hapticActuators?.[0];if(a?.pulse)Promise.resolve(a.pulse(.4,35)).catch(()=>{});}catch{}}
  function cellAt(x,y){return getCells().find(c=>x>=c.x&&x<=c.x+c.w&&y>=c.y&&y<=c.y+c.h);}
  function fromLocal(p){return cellAt((p.x/width+.5)*textureWidth,(.5-p.y/height)*textureHeight);}
  function activate(cell,c){const now=performance.now();if(!cell||now-lastTap<230)return false;lastTap=now;cell.fn();haptic(c);redraw();return true;}
  function aim(c){c.getWorldPosition(origin);c.getWorldQuaternion(q);dir.set(0,0,-1).applyQuaternion(q);ray.set(origin,dir);panel.updateWorldMatrix(true,false);const hit=ray.intersectObject(panel,false)[0];return hit?.uv?cellAt(hit.uv.x*textureWidth,(1-hit.uv.y)*textureHeight):null;}
  function positionPanel(){const c=byHand(menuHand);camera.getWorldPosition(head);
    if(c){const grip=grips[c.userData.index];(grip.visible?grip:c).getWorldPosition(wrist);}
    else{camera.getWorldDirection(dir);wrist.copy(head).addScaledVector(dir,.55);wrist.y-=.24;}
    dir.subVectors(wrist,head);if(dir.lengthSq()<.001)dir.set(0,0,-1);dir.normalize();
    target.copy(wrist).addScaledVector(dir,.10);target.y+=.12;
    // Face the viewer, rather than inheriting wrist roll that can make the canvas unreadable.
    panel.position.copy(target);panel.lookAt(head);panel.updateWorldMatrix(true,false);
  }
  function highlight(cell){hover=cell;hoverMesh.visible=!!cell;if(!cell)return;
    hoverMesh.position.set(((cell.x+cell.w/2)/textureWidth-.5)*width,(.5-(cell.y+cell.h/2)/textureHeight)*height,.002);
    hoverMesh.scale.set(cell.w/textureWidth*width,cell.h/textureHeight*height,1);}
  function resize(multiplier){menuScale=THREE.MathUtils.clamp(menuScale*multiplier,.75,1.65);panel.scale.setScalar(menuScale);panel.updateWorldMatrix(true,false);}
  function reset(){dragHand=null;stopTool();rig.rotation.set(0,0,0);rig.position.set(0,0,0);rig.updateMatrixWorld(true);
    camera.getWorldPosition(head);rig.position.x=-head.x;rig.position.z=-head.z;rig.updateMatrixWorld(true);
    pinned=false;manualHidden=false;setOpen(true);positionPanel();onReset();}
  function axes(c){const a=c?.userData.source?.gamepad?.axes||[];let x=a.length>=4?a[2]:a[0]||0,y=a.length>=4?a[3]:a[1]||0;
    return [Math.abs(x)>.18?x:0,Math.abs(y)>.18?y:0];}
  for(let i=0;i<2;i++){const c=renderer.xr.getController(i),g=renderer.xr.getControllerGrip(i);controllers.push(c);grips.push(g);
    c.userData.index=i;c.userData.connected=false;rig.add(c,g);
    const pointer=new THREE.Group();c.add(pointer);c.userData.pointer=pointer;
    const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-1)]),
      new THREE.LineBasicMaterial({color:0x8dffd9,depthTest:false,depthWrite:false,fog:false}));line.scale.z=.22;pointer.add(line);
    const ball=new THREE.Mesh(new THREE.SphereGeometry(.012,10,8),new THREE.MeshBasicMaterial({color:0xffb9ff,depthTest:false,depthWrite:false,fog:false}));
    const beam=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-1)]),new THREE.LineBasicMaterial({color:0x70ffd9,transparent:true,opacity:.48,depthTest:false,depthWrite:false,fog:false}));beam.scale.z=2;beam.visible=false;pointer.add(beam);c.userData.beam=beam;
    ball.position.z=-.22;ball.renderOrder=panel.renderOrder+2;pointer.add(ball);c.userData.ball=ball;c.userData.line=line;
    c.addEventListener('connected',e=>{c.userData.source=e.data;c.userData.connected=true;c.userData.handedness=e.data.handedness;});
    c.addEventListener('disconnected',()=>{if(activeTool===c)stopTool();if(dragHand===c)dragHand=null;c.userData.connected=false;c.userData.source=null;latched=false;});
    c.addEventListener('selectstart',()=>{if(c.userData.handedness===menuHand){toggle();return;}
      if(c.userData.handedness!==opposite()||dragHand)return;
      if(opened){const cell=aim(c)||hover;if(cell){if(!latched)activate(cell,c);latched=true;return;}if(!pinned)return;}
      if(!activeTool){activeTool=c;onToolStart(c);}});
    c.addEventListener('selectend',()=>{if(activeTool===c)stopTool();});
    c.addEventListener('squeezestart',()=>{if(c.userData.handedness===menuHand){pin();return;}if(opened&&c.userData.handedness===opposite()){stopTool();pinned=true;dragHand=c;c.getWorldPosition(origin);dragOffset.copy(panel.position).sub(origin);latched=true;}});
    c.addEventListener('squeezeend',()=>{if(dragHand===c){dragHand=null;latched=true;}});
  }
  function sessionStart(){rig.position.set(0,0,0);rig.rotation.set(0,0,0);lastTime=0;turnReady=true;homeDown=false;lastTap=-Infinity;raised=false;manualHidden=false;pinned=false;setOpen(true);}
  function sessionEnd(){stopTool();setOpen(false);rig.position.set(0,0,0);rig.rotation.set(0,0,0);lastTime=0;for(const c of controllers){c.userData.connected=false;c.userData.source=null;}}
  renderer.xr.addEventListener('sessionstart',sessionStart);renderer.xr.addEventListener('sessionend',sessionEnd);
  function update(now=performance.now()){
    if(!renderer.xr.isPresenting)return;
    const dt=lastTime?Math.min(.05,Math.max(0,(now-lastTime)/1000)):0;lastTime=now;
    const left=byHand('left'),r=byHand('right'),menu=byHand(menuHand),tool=byHand(opposite());
    const [mx,my]=axes(left),[tx]=axes(r);camera.getWorldDirection(dir);dir.y=0;
    if(dir.lengthSq()<.0001)dir.set(0,0,-1);dir.normalize();right.crossVectors(dir,yAxis).normalize();
    if(mx||my){offset.copy(right).multiplyScalar(mx).addScaledVector(dir,-my);if(offset.lengthSq()>1)offset.normalize();rig.position.addScaledVector(offset,dt*moveSpeed);
      if(Number.isFinite(bounds)){rig.position.x=THREE.MathUtils.clamp(rig.position.x,-bounds,bounds);rig.position.z=THREE.MathUtils.clamp(rig.position.z,-bounds,bounds);}}
    if(Math.abs(tx)>.65&&turnReady){turnReady=false;stopTool();camera.getWorldPosition(pivot);
      const angle=-Math.sign(tx)*snapAngle;rig.position.sub(pivot).applyAxisAngle(yAxis,angle).add(pivot);rig.rotation.y+=angle;}
    else if(Math.abs(tx)<.25)turnReady=true;
    const home=!!r?.userData.source?.gamepad?.buttons?.[3]?.pressed;if(home&&!homeDown)reset();homeDown=home;rig.updateMatrixWorld(true);
    if(menu){camera.getWorldPosition(head);const g=grips[menu.userData.index];(g.visible?g:menu).getWorldPosition(wrist);
      const dy=wrist.y-head.y;
      if(!raised&&dy>-.40){raised=true;if(!manualHidden&&!pinned)setOpen(true);}
      else if(raised&&dy<-.57){raised=false;manualHidden=false;if(!pinned)setOpen(false);}}
    if(dragHand&&opened){dragHand.getWorldPosition(origin);panel.position.copy(origin).add(dragOffset);camera.getWorldPosition(head);panel.lookAt(head);panel.updateWorldMatrix(true,false);}
    else if(opened&&!pinned)positionPanel();
    for(const c of controllers){const isTool=c===tool;c.userData.pointer.visible=c.userData.connected&&isTool;const short=opened&&isTool&&activeTool!==c;c.userData.ball.position.z=short?-.12:-.22;c.userData.line.scale.z=short?.12:.22;c.userData.beam.visible=opened&&isTool&&!dragHand&&activeTool!==c;}
    if(opened&&tool&&!dragHand&&activeTool!==tool){tool.userData.ball.getWorldPosition(tip);panel.updateWorldMatrix(true,false);local.copy(tip);panel.worldToLocal(local);
      const near=Math.abs(local.z)<.025, inside=Math.abs(local.x)<=width/2&&Math.abs(local.y)<=height/2;
      const cell=inside&&Math.abs(local.z)<.09?fromLocal(local):null;highlight(cell||aim(tool));tool.userData.beam.visible=!cell;
      tool.userData.ball.material.color.setHex(cell?0x70ffd9:0xffb9ff);
      if(near&&cell&&!latched){stopTool();latched=true;activate(cell,tool);}
      else if(Math.abs(local.z)>.055||!inside)latched=false;
    }else{highlight(null);latched=false;if(tool)tool.userData.ball.material.color.setHex(0xffb9ff);}
  }
  return {rig,controllers,update,reset,toggle,pin,resize,get open(){return opened;},get pinned(){return pinned;}};
}
