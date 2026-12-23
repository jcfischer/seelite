"""Blender authoring export. Run from the repository root with bpy 5.3."""
import bpy
from mathutils import Vector as V
from pathlib import Path
folder=Path(__file__).resolve().parent
bpy.ops.wm.open_mainfile(filepath=str(folder/'Courier-A.blend'),load_ui=False,use_scripts=False)
scene=bpy.context.scene
parts={name:[] for name in ['shell','panelThrottle','stick','lever','pedalL','pedalR']}
pivots={'panelThrottle':(0,0,0),'shell':(0,0,0),'stick':(.406,.312,-.674),'lever':(-.406,.31,-.544),'pedalL':(-.16,.864,-1.179),'pedalR':(.16,.864,-1.179)}
def marker(name,tl,tr,bl):
 def local(v):return [v.x,v.z,-v.y]
 o=bpy.data.objects.new(name,None)
 scene.collection.objects.link(o)
 o['plane']=[*local(tl),*local(tr),*local(bl)]
 return o
anchors=[]
for c in list(scene.collection.children):
 if c.name[:2] not in ['01','02','03','05','06','07','08']:continue
 keys=sorted((o for o in c.objects if o.name.startswith('Tactile key')),key=lambda o:o.location.x)
 for i,o in enumerate(keys):
  if 7<=i<14:continue
  def point(x,z):return o.matrix_world@V((x,-.016,z))
  anchors.append(marker(('left' if i<7 else 'right')+str(i%7),point(-.044,.034),point(.044,.034),point(-.044,-.034)))
 for o in list(c.objects):
  if o.type not in ['MESH','FONT']:continue
  name=o.name.split('.')[0]
  if name.startswith('screen-'):
   bl,br,tr,tl=[o.matrix_world@v.co for v in o.data.vertices]
   anchors.append(marker(name[7:],tl,tr,bl))
   continue
  x,y,z=o.location
  if c.name.startswith('02') and abs(x)>.27 and (o.type=='FONT' or name=='Key pip'):continue
  group='panelThrottle' if name in ['Panel throttle','Throttle link','Idle detent'] else 'shell'
  if c.name.startswith('07') and z>-.69:
   if x<0 and name in ['Rail','Throttle bar','Split throttle','Throttle stripe','Coupling']:group='lever'
   if x>0 and name in ['Coupling','Stick grip','Finger rest','Trigger','Grip crown','Hat switch']:group='stick'
  if c.name.startswith('06') and name in ['Rudder pedal','Toe pad','Pedal grip','Heel stop','Washer','Captive screw','Slot']:group='pedalL' if x<0 else 'pedalR'
  parts[group].append(o)
nodes=[]
for name,objects in parts.items():
 bpy.ops.object.select_all(action='DESELECT')
 for o in objects:o.select_set(True)
 bpy.context.view_layer.objects.active=objects[0]
 bpy.ops.object.convert(target='MESH')
 bpy.ops.object.join()
 ob=bpy.context.active_object
 bpy.ops.object.transform_apply(location=True,rotation=True,scale=True)
 scene.cursor.location=pivots[name]
 bpy.ops.object.origin_set(type='ORIGIN_CURSOR')
 ob.name=name
 nodes.append(ob)
bpy.ops.object.select_all(action='DESELECT')
for o in nodes+anchors:o.select_set(True)
bpy.ops.export_scene.gltf(filepath='/tmp/courier-flight.glb',export_format='GLB',use_selection=True,export_yup=True,export_texcoords=False,export_extras=True,export_apply=True)
