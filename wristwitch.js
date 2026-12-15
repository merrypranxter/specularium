// WRISTWITCH v1 — reusable Three.js WebXR controller and wearable panel layer.
// The application owns its panel texture and controls. This module owns XR input.
export function createWristwitch(THREE, {renderer, scene, camera, panel, getCells, redraw,
  onToolStart=()=>{}, onToolEnd=()=>{}, onMenuOpen=()=>{}, onReset=()=>{},
  menuHand='left', width=.52, height=.52, moveSpeed=1.35, snapAngle=Math.PI/6,
  bounds=12, textureWidth=768, textureHeight=768, settingsKey='wristwitch-settings-v1'}){
  const rig=new THREE.Group(); scene.add(rig); rig.add(camera);
  const controllers=[], grips=[];
  const head=new THREE.Vector3(), wrist=new THREE.Vector3(), target=new THREE.Vector3(),
    dir=new THREE.Vector3(), right=new THREE.Vector3(), tip=new THREE.Vector3(),
    local=new THREE.Vector3(), origin=new THREE.Vector3(), q=new THREE.Quaternion(),
    pivot=new THREE.Vector3(), offset=new THREE.Vector3(), yAxis=new THREE.Vector3(0,1,0);
  const ray=new THREE.Raycaster();
  let opened=false,pinned=false,raised=false,manualHidden=false,latched=false,hover=null,
    lastTime=0,turnReady=true,homeDown=false,lastTap=-Infinity,activeTool=null,dragHand=null,menuScale=1;
  const dragOffset=new THREE.Vector3(), previousTouch=new THREE.Vector3(), crossing=new THREE.Vector3();
  let touchArmed=false,hasPreviousTouch=false,autoReveal=true,directTouch=true;
  let sliderDrag=null,lastSliderFrame=0,session=null,lastAction='Ready',actionCount=0,paused=false;
  function recordAction(label){lastAction=label;actionCount++;}
  function releaseInputs(){endSlider();stopTool();dragHand=null;resetTouch();for(const c of controllers){c.userData.selectHeld=false;c.userData.squeezeHeld=false;}}
  function recover(){releaseInputs();menuHand=byHand(menuHand)?menuHand:byHand(opposite())?opposite():menuHand;autoReveal=false;directTouch=false;pinned=false;manualHidden=false;setOpen(true);positionPanel();saveSettings();recordAction('Recovery: trigger mode');redraw();}
  const planePoint=new THREE.Vector3(),planeLocal=new THREE.Vector3(),planeNormal=new THREE.Vector3(),planeOrigin=new THREE.Vector3(),sliderPlane=new THREE.Plane();
  try{const saved=JSON.parse(localStorage.getItem(settingsKey)||'null');if(saved){if(['left','right'].includes(saved.menuHand))menuHand=saved.menuHand;if(Number.isFinite(saved.menuScale))menuScale=THREE.MathUtils.clamp(saved.menuScale,.75,1.65);if(Number.isFinite(saved.moveSpeed))moveSpeed=THREE.MathUtils.clamp(saved.moveSpeed,.45,2.5);if(typeof saved.autoReveal==='boolean')autoReveal=saved.autoReveal;if(typeof saved.directTouch==='boolean')directTouch=saved.directTouch;}}catch{}
  panel.scale.setScalar(menuScale);
  function saveSettings(){try{localStorage.setItem(settingsKey,JSON.stringify({menuHand,menuScale,moveSpeed,autoReveal,directTouch}));}catch{}}
  function resetTouch(){latched=false;touchArmed=false;hasPreviousTouch=false;}
  function endSlider(){if(!sliderDrag)return;const drag=sliderDrag;sliderDrag=null;drag.cell.onEnd?.();resetTouch();redraw();}
  function sliderValue(cell,x){const t=THREE.MathUtils.clamp((x-cell.x)/cell.w,0,1);const lo=cell.min??0,hi=cell.max??1,step=cell.step??.01;return THREE.MathUtils.clamp(lo+Math.round((hi-lo)*t/step)*step,lo,hi);}
  function setSlider(cell,x,drag=null){const value=sliderValue(cell,x);if(drag&&drag.value===value)return;if(drag)drag.value=value;cell.onChange(value);redraw();}
  function sliderX(p){return (p.x/width+.5)*textureWidth;}
  function beginSlider(cell,c,x,kind){stopTool();endSlider();sliderDrag={cell,hand:c,kind,value:undefined};lastSliderFrame=0;setSlider(cell,x,sliderDrag);recordAction('Slider captured');haptic(c);}
  function updateSlider(now){if(!sliderDrag||now-lastSliderFrame<80)return;lastSliderFrame=now;const d=sliderDrag;panel.updateWorldMatrix(true,false);if(d.kind==='touch'){d.hand.userData.ball.getWorldPosition(planeLocal);panel.worldToLocal(planeLocal);if(Math.abs(planeLocal.z)>.065){endSlider();return;}setSlider(d.cell,sliderX(planeLocal),d);return;}d.hand.getWorldPosition(origin);d.hand.getWorldQuaternion(q);dir.set(0,0,-1).applyQuaternion(q);panel.getWorldPosition(planeOrigin);planeNormal.set(0,0,1).transformDirection(panel.matrixWorld);sliderPlane.setFromNormalAndCoplanarPoint(planeNormal,planeOrigin);ray.set(origin,dir);if(ray.ray.intersectPlane(sliderPlane,planePoint)&&planePoint.distanceTo(origin)<4){panel.worldToLocal(planeLocal.copy(planePoint));setSlider(d.cell,sliderX(planeLocal),d);}}
  function configure(options){endSlider();stopTool();dragHand=null;resetTouch();if(['left','right'].includes(options.menuHand)){menuHand=options.menuHand;raised=false;pinned=false;manualHidden=false;}if(Number.isFinite(options.moveSpeed))moveSpeed=THREE.MathUtils.clamp(options.moveSpeed,.45,2.5);if(typeof options.autoReveal==='boolean'){autoReveal=options.autoReveal;raised=false;manualHidden=false;}if(typeof options.directTouch==='boolean')directTouch=options.directTouch;saveSettings();if(opened&&!pinned)positionPanel();redraw();}
  panel.visible=false; panel.material.fog=false; panel.material.depthWrite=false;
  // Panel is in the scene, never in a reflected/artwork group.
  const hoverMesh=new THREE.Mesh(new THREE.PlaneGeometry(1,1),
    new THREE.MeshBasicMaterial({color:0x70ffd9,transparent:true,opacity:.24,depthTest:false,depthWrite:false,fog:false,side:THREE.DoubleSide}));
  hoverMesh.position.z=.002; hoverMesh.renderOrder=panel.renderOrder+1; hoverMesh.visible=false;panel.add(hoverMesh);
  function byHand(hand){return controllers.find(c=>c.userData.source?.handedness===hand&&c.userData.connected&&c.visible);}
  const opposite=()=>menuHand==='left'?'right':'left';
  function stopTool(){if(activeTool){const c=activeTool;activeTool=null;onToolEnd(c);}}
  function setOpen(value){if(opened===value)return;endSlider();opened=value;panel.visible=value;resetTouch();hover=null;hoverMesh.visible=false;
    if(value){stopTool();onMenuOpen();redraw();}else {pinned=false;dragHand=null;}}
  function toggle(){endSlider();dragHand=null;resetTouch();if(pinned){pinned=false;setOpen(true);positionPanel();return;}manualHidden=opened;setOpen(!opened);if(opened)positionPanel();}
  function pin(){endSlider();dragHand=null;resetTouch();if(!opened){manualHidden=false;setOpen(true);positionPanel();}pinned=!pinned;}
  function haptic(c){try{const g=c.userData.source?.gamepad;const a=g?.hapticActuators?.[0];if(a?.pulse)Promise.resolve(a.pulse(.4,35)).catch(()=>{});}catch{}}
  function cellAt(x,y){return getCells().find(c=>x>=c.x&&x<=c.x+c.w&&y>=c.y&&y<=c.y+c.h);}
  function fromLocal(p){return cellAt((p.x/width+.5)*textureWidth,(.5-p.y/height)*textureHeight);}
  function activate(cell,c){const now=performance.now();if(!cell||typeof cell.fn!=='function'||now-lastTap<230)return false;lastTap=now;cell.fn();recordAction('Button activated');haptic(c);redraw();return true;}
  function aimHit(c){c.getWorldPosition(origin);c.getWorldQuaternion(q);dir.set(0,0,-1).applyQuaternion(q);ray.set(origin,dir);ray.far=3;panel.updateWorldMatrix(true,false);return ray.intersectObject(panel,false)[0]||null;}
  function hitCell(hit){return hit?.uv?cellAt(hit.uv.x*textureWidth,(1-hit.uv.y)*textureHeight):null;}
  function aim(c){return hitCell(aimHit(c));}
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
  function resize(multiplier){endSlider();menuScale=THREE.MathUtils.clamp(menuScale*multiplier,.75,1.65);panel.scale.setScalar(menuScale);panel.updateWorldMatrix(true,false);resetTouch();saveSettings();}
  function travelTo(x,z,{floor=0,yaw=null}={}){
    if(![x,z,floor].every(Number.isFinite))return false;
    endSlider();dragHand=null;resetTouch();stopTool();
    if(Number.isFinite(yaw))rig.rotation.y=yaw;
    rig.updateMatrixWorld(true);renderer.xr.updateCamera?.(camera);camera.getWorldPosition(head);
    rig.position.x+=x-head.x;rig.position.z+=z-head.z;rig.position.y=floor;
    rig.updateMatrixWorld(true);renderer.xr.updateCamera?.(camera);
    // Never leave the user's controls behind after a discontinuous jump.
    pinned=false;manualHidden=false;setOpen(true);positionPanel();redraw();return true;
  }
  function reset(){travelTo(0,0,{floor:0,yaw:0});onReset();}
  function axes(c){const a=c?.userData.source?.gamepad?.axes||[];let x=a.length>=4?a[2]:a[0]||0,y=a.length>=4?a[3]:a[1]||0;
    return [Math.abs(x)>.18?x:0,Math.abs(y)>.18?y:0];}
  for(let i=0;i<2;i++){const c=renderer.xr.getController(i),g=renderer.xr.getControllerGrip(i);controllers.push(c);grips.push(g);
    c.userData.index=i;c.userData.connected=false;c.userData.selectHeld=false;c.userData.squeezeHeld=false;rig.add(c,g);
    const beacon=new THREE.Mesh(new THREE.SphereGeometry(.028,12,8),new THREE.MeshBasicMaterial({color:0xb77aff,fog:false}));beacon.visible=false;g.add(beacon);c.userData.beacon=beacon;
    const pointer=new THREE.Group();c.add(pointer);c.userData.pointer=pointer;
    const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-1)]),
      new THREE.LineBasicMaterial({color:0x8dffd9,depthTest:false,depthWrite:false,fog:false}));line.scale.z=.22;pointer.add(line);
    const ball=new THREE.Mesh(new THREE.SphereGeometry(.012,10,8),new THREE.MeshBasicMaterial({color:0xffb9ff,depthTest:false,depthWrite:false,fog:false}));
    const beam=new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(),new THREE.Vector3(0,0,-1)]),new THREE.LineBasicMaterial({color:0x70ffd9,transparent:true,opacity:.48,depthTest:false,depthWrite:false,fog:false}));beam.scale.z=2;beam.visible=false;pointer.add(beam);c.userData.beam=beam;
    ball.position.z=-.22;ball.renderOrder=panel.renderOrder+2;pointer.add(ball);c.userData.ball=ball;c.userData.line=line;
    c.addEventListener('connected',e=>{c.userData.source=e.data;c.userData.connected=true;c.userData.handedness=e.data.handedness;c.userData.selectHeld=false;c.userData.squeezeHeld=false;recordAction(e.data.handedness+' connected');});
    c.addEventListener('disconnected',()=>{if(activeTool===c)stopTool();if(sliderDrag?.hand===c)endSlider();if(dragHand===c)dragHand=null;c.userData.connected=false;c.userData.source=null;c.userData.selectHeld=false;c.userData.squeezeHeld=false;resetTouch();recordAction('Controller disconnected');});
    function selectStart(){if(paused||c.userData.selectHeld)return;c.userData.selectHeld=true;recordAction(c.userData.handedness+' trigger');if(c.userData.handedness===menuHand){toggle();return;}
      if(c.userData.handedness!==opposite()||dragHand)return;
      if(opened){const hit=aimHit(c);const cell=hitCell(hit);c.userData.ball.getWorldPosition(tip);panel.worldToLocal(local.copy(tip));const contact=directTouch&&Math.abs(local.z)<.055?fromLocal(local):null;if(contact||hit){const chosen=contact||cell;if(chosen?.onChange){beginSlider(chosen,c,contact?sliderX(local):hit.uv.x*textureWidth,'ray');return;}if(!(contact&&latched))activate(chosen,c);if(contact)latched=true;return;}if(!pinned)return;}
      if(!activeTool){activeTool=c;onToolStart(c);}}
    function selectEnd(){c.userData.selectHeld=false;if(sliderDrag?.hand===c)endSlider();if(activeTool===c)stopTool();}
    function squeezeStart(){if(paused||c.userData.squeezeHeld)return;c.userData.squeezeHeld=true;recordAction(c.userData.handedness+' grip');endSlider();if(c.userData.handedness===menuHand){pin();return;}if(opened&&c.userData.handedness===opposite()){stopTool();pinned=true;dragHand=c;c.getWorldPosition(origin);dragOffset.copy(panel.position).sub(origin);latched=true;}}
    function squeezeEnd(){c.userData.squeezeHeld=false;if(dragHand===c){dragHand=null;resetTouch();}}
    c.userData.input={selectStart,selectEnd,squeezeStart,squeezeEnd};
    c.addEventListener('selectstart',selectStart);c.addEventListener('selectend',selectEnd);c.addEventListener('squeezestart',squeezeStart);c.addEventListener('squeezeend',squeezeEnd);
  }
  function visibilityChanged(){paused=session?.visibilityState!=='visible';if(paused)releaseInputs();else{lastTime=0;resetTouch();}recordAction(paused?'XR paused':'XR resumed');}
  function sessionStart(){session=renderer.xr.getSession();paused=false;session?.addEventListener('visibilitychange',visibilityChanged);rig.position.set(0,0,0);rig.rotation.set(0,0,0);lastTime=0;turnReady=true;homeDown=false;lastTap=-Infinity;raised=false;manualHidden=false;pinned=false;setOpen(true);}
  function sessionEnd(){session?.removeEventListener('visibilitychange',visibilityChanged);session=null;paused=false;releaseInputs();setOpen(false);rig.position.set(0,0,0);rig.rotation.set(0,0,0);lastTime=0;for(const c of controllers){c.userData.connected=false;c.userData.source=null;}}
  renderer.xr.addEventListener('sessionstart',sessionStart);renderer.xr.addEventListener('sessionend',sessionEnd);
  function update(now=performance.now()){
    if(!renderer.xr.isPresenting||paused)return;
    // Three.js updates the XR camera during render; refresh before reading the pose for input.
    renderer.xr.updateCamera?.(camera);
    const dt=lastTime?Math.min(.05,Math.max(0,(now-lastTime)/1000)):0;lastTime=now;
    const left=byHand('left'),r=byHand('right'),menu=byHand(menuHand),tool=byHand(opposite());
    // Recover missing event edges on tracked, XR-standard gamepads. Event handlers are idempotent.
    for(const c of controllers){if(!c.userData.connected||!c.visible){if(c.userData.selectHeld||c.userData.squeezeHeld){c.userData.input.selectEnd();c.userData.input.squeezeEnd();}continue;}const g=c.userData.source?.gamepad;if(g?.mapping!=='xr-standard')continue;const b=g.buttons;if(b[0]){if(b[0].pressed&&!c.userData.selectHeld)c.userData.input.selectStart();else if(!b[0].pressed&&c.userData.selectHeld)c.userData.input.selectEnd();}if(b[1]){if(b[1].pressed&&!c.userData.squeezeHeld)c.userData.input.squeezeStart();else if(!b[1].pressed&&c.userData.squeezeHeld)c.userData.input.squeezeEnd();}}
    const [mx,my]=axes(left),[tx]=axes(r);camera.getWorldDirection(dir);dir.y=0;
    if(dir.lengthSq()<.0001)dir.set(0,0,-1);dir.normalize();right.crossVectors(dir,yAxis).normalize();
    if((mx||my)&&!sliderDrag&&!dragHand){if(activeTool)stopTool();offset.copy(right).multiplyScalar(mx).addScaledVector(dir,-my);if(offset.lengthSq()>1)offset.normalize();rig.position.addScaledVector(offset,dt*moveSpeed);
      const limit=typeof bounds==='function'?bounds():bounds;if(Number.isFinite(limit)){rig.position.x=THREE.MathUtils.clamp(rig.position.x,-limit,limit);rig.position.z=THREE.MathUtils.clamp(rig.position.z,-limit,limit);}}
    if(Math.abs(tx)>.65&&turnReady&&!sliderDrag&&!dragHand){turnReady=false;stopTool();camera.getWorldPosition(pivot);
      const angle=-Math.sign(tx)*snapAngle;rig.position.sub(pivot).applyAxisAngle(yAxis,angle).add(pivot);rig.rotation.y+=angle;}
    else if(Math.abs(tx)<.25)turnReady=true;
    const home=!!r?.userData.source?.gamepad?.buttons?.[3]?.pressed;if(home&&!homeDown)reset();homeDown=home;rig.updateMatrixWorld(true);
    if(menu&&autoReveal&&!dragHand&&!sliderDrag){camera.getWorldPosition(head);const g=grips[menu.userData.index];(g.visible?g:menu).getWorldPosition(wrist);
      const dy=wrist.y-head.y;
      if(!raised&&dy>-.48){raised=true;if(!manualHidden&&!pinned)setOpen(true);}
      else if(raised&&dy<-.63){raised=false;manualHidden=false;if(!pinned)setOpen(false);}}
    if(dragHand&&opened){dragHand.getWorldPosition(origin);panel.position.copy(origin).add(dragOffset);camera.getWorldPosition(head);panel.lookAt(head);panel.updateWorldMatrix(true,false);}
    else if(opened&&!pinned)positionPanel();
    for(const c of controllers){const isTool=c===tool;c.userData.beacon.visible=c===menu&&c.userData.connected&&!opened;c.userData.pointer.visible=c.userData.connected&&isTool;const short=opened&&isTool&&activeTool!==c;c.userData.ball.position.z=short?-.12:-.22;c.userData.line.scale.z=short?.12:.22;c.userData.beam.visible=opened&&isTool&&!dragHand&&activeTool!==c;}
    if(sliderDrag){updateSlider(now);highlight(sliderDrag?.cell||null);return;}
    if(opened&&tool&&!dragHand&&activeTool!==tool){tool.userData.ball.getWorldPosition(tip);panel.updateWorldMatrix(true,false);local.copy(tip);panel.worldToLocal(local);
      const inside=Math.abs(local.x)<=width/2&&Math.abs(local.y)<=height/2;
      const cell=directTouch&&inside&&local.z>-.035&&local.z<.09?fromLocal(local):null;
      const rayCell=aim(tool);highlight(cell||rayCell);tool.userData.beam.visible=!cell;
      tool.userData.ball.material.color.setHex(cell||rayCell?0x70ffd9:0xffb9ff);
      // Arm on the front side, activate once on approach; interpolate fast plane crossings.
      if(local.z>.055){touchArmed=true;latched=false;}
      if(directTouch&&touchArmed&&!latched&&hasPreviousTouch&&previousTouch.z>.014&&local.z<=.014){
        const fraction=THREE.MathUtils.clamp((previousTouch.z-.014)/(previousTouch.z-local.z),0,1);
        crossing.copy(previousTouch).lerp(local,fraction);const hit=fromLocal(crossing);
        if(hit){latched=true;touchArmed=false;stopTool();if(hit.onChange)beginSlider(hit,tool,sliderX(crossing),'touch');else activate(hit,tool);}
      }
      previousTouch.copy(local);hasPreviousTouch=true;
    }else{highlight(null);resetTouch();if(tool)tool.userData.ball.material.color.setHex(0xffb9ff);}
  }
  return {rig,controllers,update,reset,travelTo,toggle,pin,resize,configure,recover,get diagnostics(){return {left:!!byHand('left'),right:!!byHand('right'),lastAction,actionCount,paused,slider:!!sliderDrag,grab:!!dragHand,menu:opened};},get settings(){return {menuHand,menuScale,moveSpeed,autoReveal,directTouch};},get open(){return opened;},get pinned(){return pinned;}};
}
