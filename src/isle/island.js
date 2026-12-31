import * as Three from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { catCoat } from '../lib/cat-coats.js'

const {PI,cos,sin}=Math, tau=PI*2
const cream=0xfff5db, snow=0xfffdf6, honey=0xffa02d, ink=0x362838, mint=0x18bca4, deep=0x126d76, sky=0x62cdee, oak=0xbf6434, pine=0xf2aa54, scarlet=0xff4d31, lemon=0xffca19, violet=0x8665e9
const foliage=[0x46bb53,0x7ed634,0xb7e635,0x24a965,0x5ec841]
const faceMaterial=new Three.MeshStandardMaterial({vertexColors:true,roughness:.87})
const shadingMaterial=new Three.MeshBasicMaterial({vertexColors:true,transparent:true,depthWrite:false})
const forms=new Map()
function form(key,create){
  if(!forms.has(key))forms.set(key,create())
  return forms.get(key)
}
function group(parent,left=0,up=0,front=0,yaw=0){
  const node=new Three.Group()
  node.position.set(left,up,front)
  node.rotation.y=yaw
  parent.add(node)
  return node
}
function clay(parent,shape,color,left,up,front,width=1,height=1,depth=1){
  const mesh=new Three.Mesh(shape,faceMaterial)
  mesh.position.set(left,up,front)
  mesh.scale.set(width,height,depth)
  mesh.userData.paint=color
  parent.add(mesh)
  return mesh
}
// 主角显式保留高细分。远处树冠与细小果实按体积控制面数。
function ball(parent,color,left,up,front,width,height=width,depth=width,segments=width>=.48?18:width>=.22?12:width>=.12?10:7){
  return clay(parent,form('ball'+segments,()=>new Three.SphereGeometry(1,segments,Math.ceil(segments*.65))),color,left,up,front,width,height,depth)
}
function box(parent,color,left,up,front,width,height,depth,radius=.045){
  const shape=form([width,height,depth,radius].join(' '),()=>new RoundedBoxGeometry(width,height,depth,1,radius))
  return clay(parent,shape,color,left,up,front)
}
function tube(parent,color,coords,size,segments=12){
  const path=new Three.CatmullRomCurve3(coords.map(triple=>new Three.Vector3(...triple)))
  return clay(parent,new Three.TubeGeometry(path,segments,size,8,false),color,0,0,0)
}
function rod(parent,color,left,up,front,top,bottom,height,steps=20){
  return clay(parent,form([top,bottom,height,steps].join('c'),()=>new Three.CylinderGeometry(top,bottom,height,steps)),color,left,up,front)
}
function ring(parent,color,left,up,front,radius,size){
  return clay(parent,form(radius+'r'+size,()=>new Three.TorusGeometry(radius,size,8,radius<.25?18:28)),color,left,up,front)
}
function fleck(parent,color,left,up,front,width,depth){
  // 水面反光和草地斑点只露出顶面，复用一片椭圆。
  clay(parent,form('fleck',()=>new Three.CircleGeometry(1,10)),color,left,up,front,width,depth).rotation.x=-PI/2
}
function shade(parent,left,up,front,width,depth,strength=.25){
  const geometry=new Three.RingGeometry(.0001,1,32,5)
  const point=geometry.attributes.position,colors=[]
  for(let index=0;index<point.count;index++){
    const distance=Math.hypot(point.getX(index),point.getY(index))
    colors.push(.052,.043,.035,strength*(1-distance*distance)**3)
  }
  geometry.setAttribute('color',new Three.Float32BufferAttribute(colors,4))
  const mesh=new Three.Mesh(geometry,shadingMaterial)
  mesh.rotation.x=-PI/2
  mesh.scale.set(width,depth,1)
  mesh.position.set(left,up,front)
  parent.add(mesh)
}
function batch(node,coatMeshes){
  const stack=[],shades=[],parts=[]
  let offset=0
  for(const mesh of [...node.children]){
    if(mesh.isGroup){batch(mesh,coatMeshes);continue}
    mesh.updateMatrix()
    const raw=mesh.geometry
    const shape=raw.index?raw.clone():raw.clone().setIndex(Array.from({length:raw.attributes.position.count},(_,index)=>index))
    shape.deleteAttribute('uv')
    if(mesh.material===shadingMaterial)shades.push(shape.applyMatrix4(mesh.matrix))
    else {
      // 数字为固定色，毛色部位只保留合并后的顶点区间与原始明暗。
      const paint=mesh.userData.paint,normal=shape.attributes.normal
      const tint=typeof paint==='string'?new Float32Array(normal.count):null
      const color=new Three.Color(tint?catCoat()[paint]:paint)
      const colors=new Three.BufferAttribute(new Float32Array(normal.count*3),3)
      for(let index=0;index<normal.count;index++){
        const amount=.97+Math.min(normal.getY(index),0)*.24
        colors.setXYZ(index,color.r*amount,color.g*amount,color.b*amount)
        if(tint)tint[index]=amount
      }
      if(tint)parts.push({paint,offset,tint})
      offset+=normal.count
      shape.setAttribute('color',colors)
      stack.push(shape.applyMatrix4(mesh.matrix))
    }
    node.remove(mesh)
  }
  if(stack.length){
    const mesh=new Three.Mesh(mergeGeometries(stack),faceMaterial)
    mesh.castShadow=true
    mesh.receiveShadow=true
    if(parts.length)coatMeshes.push({parts,colors:mesh.geometry.attributes.color})
    node.add(mesh)
  }
  if(shades.length)node.add(new Three.Mesh(mergeGeometries(shades),shadingMaterial))
}
function paintCat(coatMeshes,coat){
  const color=new Three.Color()
  for(const {parts,colors} of coatMeshes){
    for(const {paint,offset,tint} of parts){
      color.set(coat[paint])
      for(let index=0;index<tint.length;index++){
        const amount=tint[index]
        colors.setXYZ(offset+index,color.r*amount,color.g*amount,color.b*amount)
      }
    }
    colors.needsUpdate=true
  }
}
function flatten(node){
  for(const child of [...node.children]){
    if(!child.isGroup)continue
    flatten(child)
    if(child.userData.live)continue
    child.updateMatrix()
    for(const item of [...child.children]){
      item.applyMatrix4(child.matrix)
      node.add(item)
    }
    node.remove(child)
  }
}
function joint(...args){const node=group(...args);node.userData.live=true;return node}

function landscape(root,random){
  const edges=[[-.44,5.28,0xe79544],[-.3,5.52,0xf9ba59],[-.15,5.62,0xffda82],[.04,5.56,0xffdf97],[.16,5.39,0xffdc80],[.2,5.08,0xf4b24e],[.23,5.12,0x659d1d],[.4,5.12,0x73bd24],[.52,5.01,0x9dd929],[.56,4.75,0xb6de36],[.56,0,0xaddef0]]
  const contour=angle=>1+.025*cos(5*angle)+.032*sin(3*angle)+.013*cos(angle*8)
  for(let row=0;row<edges.length-1;row++){
    const [base,outer,color]=edges[row], [top,inner]=edges[row+1]
    const vertices=[],indices=[]
    for(let count=0;count<=96;count++){
      const angle=count*tau/96
      for(const [radius,height] of [[outer,base],[inner,top]])vertices.push(radius*contour(angle)*cos(angle),height,radius*contour(angle)*sin(angle)*.794)
      const offset=count*2
      if(count<96)indices.push(offset,offset+1,offset+2,offset+1,offset+3,offset+2)
    }
    const geometry=new Three.BufferGeometry()
    geometry.setAttribute('position',new Three.Float32BufferAttribute(vertices,3))
    geometry.setIndex(indices)
    geometry.computeVertexNormals()
    clay(root,geometry,row===edges.length-2?0xb2df3e:color,0,0,0)
  }
  for(let index=0;index<210;index++){
    const angle=random()*tau, radius=1.6+random()*3.19
    const left=cos(angle)*radius,front=sin(angle)*radius*.79
    if(Math.abs(left)<.95||front>2.7&&left<2&&left>0)continue
    if(index%5===0){
      for(let blade=-1;blade<2;blade++)ball(root,blade?0x77bd29:0x489c34,left+blade*.049,.61,front,.026,.065+random()*.09,.022,6).rotation.z=-blade*.49
    }else fleck(root,index%2?0xd6ef55:0x96d537,left,.565,front,.035+random()*.085,.04)
  }
  for(let count=0;count<19;count++){
    const angle=count/19*tau
    const left=5.29*contour(angle)*cos(angle),front=5.29*.79*contour(angle)*sin(angle)
    for(let sub=0;sub<3;sub++){
      const size=random()*.12+.045
      ball(root,sub?0xffecad:0xe69253,left+random()*.22,.123,front+random()*.1,size,size*.62,size*.7,8)
    }
  }
}

function tree(parent,left,front,scale,variant=0){
  const trunk=group(parent,left,0,front)
  trunk.scale.setScalar(scale)
  shade(trunk,0,.009,0,1.58,1.21,.38)
  rod(trunk,oak,0,.58,0,.1,.19,1.24)
  for(const side of [-1,1])rod(trunk,oak,.18*side,.8,0,.07,.09,.61).rotation.z=-side*.81
  if(variant===2){
    for(let tier=0;tier<3;tier++){
      const radius=.77-tier*.135
      rod(trunk,[0x168a67,0x25b86a,0x78d844][tier],0,1.27+tier*.56,0,.11,radius,1.3,14)
      ball(trunk,[0x168a67,0x25b86a,0x78d844][tier],0,.66+tier*.56,0,radius,.19,radius)
    }
  }else{
    const palette=variant?[0x45b538,0x69c62b,0x98d825]:[0x099b69,0x26b45a,0x48c44d]
    ball(trunk,palette[0],0,1.5,0,1.01,.83,.86)
    ball(trunk,palette[1],-.48,1.67,.16,.61,.67,.63)
    ball(trunk,palette[1],.48,1.62,.15,.63,.75,.61)
    ball(trunk,palette[2],0,2.06,-.02,.8,.83,.79)
    ball(trunk,palette[1],-.05,1.58,.46,.66,.59,.52)
    for(const [across,high,far] of [[-.65,1.7,.77],[.43,2,.76],[.1,1.31,.94],[-.23,2.42,.64],[.86,1.42,.58]]){
      ball(trunk,variant?0xff7624:0xffc114,across,high,far,.147)
      ball(trunk,0x228435,across+.04,high+.14,far,.088,.038,.038).rotation.z=.6
    }
  }
}
function flowers(parent,left,front,color,amount=3){
  for(let count=0;count<amount;count++){
    const stem=group(parent,left+cos(count*2.3)*.23,0,front+.19*sin(count*2.3),cos(count*4)*.65)
    const height=count%2?.22:.315
    rod(stem,0x389e37,0,height/2,0,.018,.021,height,6)
    ball(stem,0x55bd28,.06,height/2,0,.035,.1,.03,7).rotation.z=-.82
    for(let petal=0;petal<5;petal++){
      const angle=petal*tau/5
      ball(stem,color,cos(angle)*.082,height+sin(angle)*.063,-sin(angle)*.052,.064,.06,.055,7)
    }
    ball(stem,lemon,0,height+.024,.037,.066,.06,.057,8)
  }
}
function cottage(parent){
  const hut=group(parent,-1.56,0,-1.38,.35)
  shade(hut,0,.012,0,2.7,2.17,.53)
  box(hut,oak,0,.135,0,2.81,.27,2.19,.1)
  box(hut,cream,0,1.09,0,2.71,1.97,2.1,.095)
  for(const side of [-1,1]){
    const roof=group(hut,.79*side,2.58,0)
    roof.rotation.z=-side*.711
    box(roof,0xab4231,0,-.124,0,2.25,.2,2.56,.073)
    for(let tile=0;tile<6;tile++){
      box(roof,[0xfb5029,0xff6633,0xff5b33][tile%3],0,.005,(tile-2.5)*.445,2.21,.25,.5,.12)
      for(let cross=0;cross<3;cross++)box(roof,0xe34522,side*(cross-.9)*.54,.049,(tile-2.5)*.445,.042,.18,.438,.02)
    }
    box(roof,0xffcf82,0,-.161,1.31,2.22,.15,.13)
    box(hut,0xf7af63,side*1.286,1,.99,.13,1.75,.18)
  }
  const gable=new Three.Shape()
  gable.moveTo(-1.33,1.9);gable.lineTo(1.33,1.9);gable.lineTo(0,3.08)
  clay(hut,new Three.ExtrudeGeometry(gable,{depth:2.04,bevelThickness:.034,bevelSize:.036,bevelSegments:2}),cream,0,0,-1.02)
  rod(hut,scarlet,0,3.27,0,.132,.132,2.76).rotation.x=PI/2
  rod(hut,deep,0,2.38,1.088,.28,.28,.12).rotation.x=PI/2
  ring(hut,pine,0,2.38,1.16,.3,.066)
  for(const angle of [0,PI/2])box(hut,cream,0,2.38,1.166,.054,.49,.04).rotation.z=angle
  box(hut,0xe47b44,-.81,3,-.39,.53,1,.52,.08)
  box(hut,0xa14133,-.81,3.5,-.39,.65,.18,.62,.065)
  box(hut,oak,-.42,.928,1.065,.96,1.52,.09,.04)
  box(hut,0x178a90,-.42,.892,1.137,.82,1.465,.12,.045)
  for(let plank=0;plank<4;plank++)box(hut,0x22b4ac,-.72+plank*.2,.876,1.198,.187,1.41,.06,.026)
  ring(hut,cream,-.42,1.26,1.25,.159,.036)
  ball(hut,deep,-.42,1.26,1.23,.16,.16,.026)
  ball(hut,lemon,-.145,.79,1.27,.079)
  box(hut,pine,-.42,.135,1.37,1.17,.24,.48)
  for(const side of [1,-1]){
    const window=group(hut,side>0?.67:-1.37,1.04,side>0?1.09:-.1,side>0?0:-PI/2)
    box(window,oak,0,0,0,.77,.84,.12)
    box(window,deep,0,0,.065,.648,.718,.074)
    box(window,cream,0,0,.111,.045,.7,.05)
    box(window,cream,0,0,.111,.661,.04,.05)
    box(window,pine,0,-.465,.066,.892,.16,.28)
    for(let plant=0;plant<5;plant++)ball(window,plant%2?0x4aa627:0x6dc735,(plant-2)*.142,-.331,.154,.115)
  }
  for(let step=0;step<6;step++){
    const stone=ball(parent,step%2?0xffe196:cream,-1.5+step*.157,.013,step*.56-.01,.46,.066,.26,10)
    stone.rotation.y=.21*cos(step)
  }
  return hut.localToWorld(new Three.Vector3(-.81,3.49,-.39))
}
function windmill(parent){
  const post=group(parent,1.77,0,-2.35,-.17)
  rod(post,snow,0,1.79,0,.081,.162,3.58)
  rod(post,mint,0,.18,0,.181,.23,.36)
  box(post,cream,0,3.51,0,.45,.45,.7,.19)
  const wheel=joint(post,0,3.51,.39)
  wheel.rotation.z=.479
  for(let count=0;count<3;count++){
    const blade=group(wheel)
    blade.rotation.z=count*tau/3
    ball(blade,snow,.043,.729,0,.14,.782,.059).rotation.z=.108
    ball(blade,0xff6d3b,-.017,1.347,0,.086,.18,.049).rotation.z=.12
  }
  ball(wheel,0xffb62c,0,0,.058,.192)
  ball(wheel,0xff6f2d,0,0,.194,.099)
  return wheel
}
function dumbbell(parent,left,up,front,size,color){
  const dumb=group(parent,left,up,front)
  dumb.scale.setScalar(size)
  rod(dumb,0xf0cca2,0,0,0,.08,.08,1.31).rotation.z=PI/2
  for(const side of [-1,1]){
    for(const [offset,radius] of [[.399,.313],[.58,.249]]){
      rod(dumb,color,side*offset,0,0,radius,radius,.169,12).rotation.z=PI/2
      ring(dumb,color,side*offset,0,0,radius-.042,.055).rotation.y=PI/2
    }
    rod(dumb,cream,side*.675,0,0,.076,.076,.08).rotation.z=PI/2
  }
  return dumb
}
function gym(parent){
  const deck=group(parent,2.85,.01,1.34,-.53)
  shade(deck,0,.008,0,2.19,1.54,.44)
  box(deck,0x694ccd,0,.047,0,2.42,.085,1.4,.038)
  box(deck,0xa290fa,0,.09,0,2.42,.049,1.4,.024)
  rod(deck,violet,1,.25,0,.206,.206,1.4,24).rotation.x=PI/2
  ring(deck,0xd6caff,1,.25,.7,.14,.036)
  dumbbell(deck,-.09,.39,.075,.95,0x2f4785).rotation.y=-.28
  shade(deck,-.09,.122,.075,1.02,.65,.36)
  rod(deck,sky,-.914,.44,-.31,.147,.147,.647)
  rod(deck,deep,-.914,.78,-.31,.139,.139,.128)
  rod(deck,cream,-.914,.862,-.31,.06,.06,.053)
  rod(deck,cream,-.914,.418,-.31,.15,.15,.092)
  for(let index=0;index<3;index++)box(deck,0xeae1ff,-.96+index*.14,.119,.35,.065,.008,.34)
}
function garden(parent){
  const bed=group(parent,-3.23,.01,1.04,.58)
  shade(bed,0,.012,0,1.9,1.24,.38)
  box(bed,0x87451e,0,.115,0,2.07,.23,1.28)
  for(const side of [1,-1]){
    box(bed,pine,side*1.046,.119,0,.161,.284,1.46)
    box(bed,0xe58636,0,.12,side*.65,2.13,.261,.137)
    for(const along of [1,-1])box(bed,oak,1.02*side,.15,.66*along,.173,.345,.177)
  }
  const blooms=[]
  for(let index=0;index<8;index++){
    const stem=group(bed,(index%4-1.5)*.49,.222,index<4?-.27:.275)
    const height=index%2?.48:.66
    rod(stem,0x36921f,0,height/2,0,.036,.043,height,8)
    for(const side of [-1,1])ball(stem,side===1?0x72ce28:0x57b41d,side*.109,.186,0,.091,.23,.092).rotation.z=-side*.704
    const bloom=joint(stem,0,height,0)
    for(let petal=0;petal<5;petal++){
      const angle=petal*tau/5
      ball(bloom,[0xff6b85,0xffc400,0xf75432,0xffd60b][index%4],.09*cos(angle),.066,.09*sin(angle),.098,.158,.098)
    }
    ball(bloom,lemon,0,.088,0,.088)
    blooms.push(bloom)
  }
  return blooms
}
function dock(parent){
  const pier=group(parent,1.03,0,3.36,.49)
  for(let row=0;row<6;row++){
    box(pier,row%2?0xeb9342:pine,0,-.044,row*.343,1.538,.14,.329,.035)
    for(const side of [-1,1])ball(pier,oak,side*.64,.03,row*.343,.031,.009,.031,7)
  }
  for(const side of [-1,1]){
    box(pier,oak,side*.595,-.16,.88,.148,.122,1.9)
    for(const along of [0,1]){
      rod(pier,oak,side*.737,-.268,1.52*along+.08,.148,.163,1.078)
      rod(pier,0xffce7c,side*.737,.269,1.52*along+.08,.121,.121,.027)
      for(const high of [.104,.177])ring(pier,cream,side*.737,high,1.52*along+.08,.141,.04).rotation.x=PI/2
    }
  }
  const buoy=group(pier,.72,.007,1.794)
  buoy.rotation.x=-.5
  ring(buoy,scarlet,0,0,0,.31,.098)
  for(let count=0;count<4;count++)clay(buoy,new Three.TorusGeometry(.31,.103,10,6,.5),snow,0,0,0).rotation.z=count*PI/2+.3
}
function mailbox(parent){
  const post=group(parent,-1.74,0,2.48,.35)
  shade(post,0,.009,0,.69,.48,.34)
  box(post,oak,0,.435,0,.147,.896,.155)
  box(post,pine,0,.84,0,.78,.131,.65)
  box(post,scarlet,0,1.135,0,.711,.551,.606,.153)
  box(post,0xbf2c28,0,1.09,.297,.511,.316,.066,.036)
  box(post,cream,0,1.102,.345,.366,.206,.025,.012)
  tube(post,0xd46830,[[-.15,1.171,.365],[0,1.073,.365],[.15,1.171,.365]],.012)
  box(post,deep,.355,1.344,0,.05,.499,.054)
  box(post,lemon,.454,1.524,0,.24,.143,.05)
}
function storyTime(head,body){
  const glasses=joint(head)
  tube(glasses,ink,[[-.118,.018,.967],[0,.063,.987],[.118,.018,.967]],.027)
  const book=joint(body,0,.81,1.012)
  const halves=[]
  for(const side of [-1,1]){
    const lens=group(glasses,.44*side,.009,.902,side*.32)
    ring(lens,ink,0,0,0,.301,.033)
    tube(lens,ink,[[.291*side,.026,0],[.409*side,.068,-.065],[.548*side,.117,-.26]],.025)
    const leaf=joint(book)
    halves.push(leaf)
    box(leaf,0x2479c3,.395*side,0,.027,.806,.768,.084,.036)
    box(leaf,cream,.385*side,0,-.066,.729,.718,.142,.032)
    box(leaf,0x408bce,.384*side,0,-.141,.749,.752,.034,.016)
    for(const height of [-.312,.312])box(leaf,0xffdb85,.393*side,height,.071,.653,.019,.012,.005)
    if(side===1){
      ball(leaf,0xffcd63,.405,-.031,.069,.137,.087,.019)
      for(const offset of [-1,0,1])ball(leaf,0xffcd63,.405+offset*.112,.142-.041*Math.abs(offset),.073,.044,.055,.015)
      box(leaf,scarlet,.23,-.384,-.053,.106,.256,.027,.011)
    }
  }
  box(book,0x175490,0,0,.031,.117,.781,.156,.046)
  return {book,glasses,halves}
}
function curledTail(body){
  const tail=joint(body,.6,.29,-.19)
  const curl=[[0,0,0],[.45,.18,-.19],[.81,.55,-.18],[.917,1.122,-.21],[.701,1.31,-.183]]
  // 沿同一根曲管分色，色环两端共用轮廓，避免圆柱套在弯处互相穿插。
  const path=new Three.CatmullRomCurve3(curl.map(point=>new Three.Vector3(...point)))
  const sides=12,ringSize=sides+1
  const tubeShape=new Three.TubeGeometry(path,32,.145,sides)
  let start=0
  for(const [end,paint] of [[15,'tail'],[18,'stripe'],[21,'tail'],[24,'stripe'],[28,'tail'],[32,'tip']]){
    const band=new Three.BufferGeometry()
    for(const name of ['position','normal']){
      const values=tubeShape.attributes[name].array.subarray(start*ringSize*3,(end+1)*ringSize*3)
      band.setAttribute(name,new Three.BufferAttribute(values,3))
    }
    const indices=tubeShape.index.array.slice(start*sides*6,end*sides*6)
    band.setIndex(new Three.BufferAttribute(indices.map(index=>index-start*ringSize),1))
    clay(tail,band,paint,0,0,0)
    start=end
  }
  ball(tail,'tip',...curl[4],.145,.145,.145,16)
  return tail
}
function kitten(parent){
  const body=joint(parent,.14,.011,.924,-.12)
  const shadow=joint(parent,.14,.016,.924)
  shade(shadow,0,0,0,1.61,1.19,.45)
  const tail=curledTail(body)
  ball(body,'left',0,.78,0,.793,.867,.664,24)
  ball(body,'light',0,.731,.186,.708,.765,.588,24)
  const head=joint(body,0,1.883,0)
  head.rotation.x=-.248
  ball(head,'light',0,0,0,1.102,.926,.876,40)
  const eyes=[],ears=[],arms=[],weights=[]
  for(const side of [-1,1]){
    const fur=side<0?'left':'right'
    const ear=joint(head,side*.732,.694,-.002)
    ear.rotation.z=-side*.374
    ears.push({node:ear,base:ear.rotation.z,side})
    const outline=new Three.Shape()
    outline.moveTo(-.338,-.213);outline.quadraticCurveTo(-.277,.167,-.07,.476);outline.quadraticCurveTo(0,.572,.07,.476);outline.quadraticCurveTo(.307,.207,.338,-.213);outline.closePath()
    clay(ear,new Three.ExtrudeGeometry(outline,{depth:.155,bevelSize:.083,bevelThickness:.137,bevelSegments:5}),fur,0,0,-.065)
    clay(ear,new Three.ExtrudeGeometry(outline,{depth:.04,bevelSize:.058,bevelThickness:.044,bevelSegments:3}),'ear',0,.069,.206,.633,.642,.65)
    // 两侧额毛沿弧线拼接，共用椭球法线，避免同色时出现光照接缝。
    const cap=new Three.SphereGeometry(1,24,16,side*PI/2,PI,0,1.1)
    const {position,normal}=cap.attributes
    for(let index=0;index<position.count;index++){
      const latitude=Math.acos(position.getY(index))
      const angle=Math.atan2(position.getX(index),position.getZ(index))+.17*sin(latitude*3.8)
      const polar=latitude*(.799-.279*Math.exp(-angle*angle*19)+.055*sin(angle*5))/.8
      const across=sin(polar)*sin(angle),up=cos(polar),front=sin(polar)*cos(angle)
      position.setXYZ(index,1.116*across,.94*up,.894*front)
      normal.setXYZ(index,across/1.116,up/.94,front/.894)
    }
    cap.normalizeNormals()
    clay(head,cap,fur,0,0,0)
    const eye=joint(head,side*.431,.016,.798,side*.265)
    ball(eye,ink,0,0,0,.094,.138,.064,18)
    ball(eye,snow,-.023,.051,.058,.026)
    eyes.push({node:eye,side})
    ball(head,0xff9a89,side*.673,-.17,.674,.138,.077,.031).rotation.y=side*.67
    ball(head,'light',side*.115,-.134,.83,.199,.137,.082,12)
    tube(head,ink,[[0,-.134,.917],[.061*side,-.195,.922],[.134*side,-.179,.914],[.175*side,-.139,.91]],.022)
    for(let whisker=0;whisker<2;whisker++)tube(head,'whisker',[[.892*side,-.1-whisker*.115,.477],[1.035*side,-.092-whisker*.15,.446],[1.245*side,-.064-whisker*.23,.403]],.019,6)
    ball(body,'light',side*.517,.22,.436,.324,.241,.37,16)
    for(const toe of [-1,0,1])ball(body,'light',side*.517+toe*.131,.215,.694-Math.abs(toe)*.02,.126,.144,.122,10)
    const arm=joint(body,.62*side,1,.272)
    ball(arm,fur,0,-.159,0,.205,.311,.233,16)
    ball(arm,'light',0,-.391,.082,.203,.23,.224,16)
    const weight=joint(arm,0,-.458,.247)
    dumbbell(weight,0,0,0,.626,0x42468c)
    weights.push(weight)
    arms.push(arm)
  }
  const stripes=joint(head)
  for(const side of [-1,0,1]){
    const stripe=group(stripes,0,0,0,side*.38)
    tube(stripe,'stripe',[[0,.922,.015],[0,.927,.204],[0,.86,.37],[0,.796,.467]],.055,9)
    ball(stripe,'stripe',0,.795,.467,.054)
  }
  ball(head,ink,0,-.099,.913,.081,.053,.037,12)
  ball(body,'scarf',0,1.118,0,.812,.223,.733,24)
  box(body,'scarf',0,.995,.67,.445,.445,.077,.048).rotation.z=.785
  ball(body,lemon,0,.867,.763,.139,.139,.139,14)
  ball(body,oak,0,.843,.901,.03)
  tube(body,oak,[[0,.843,.901],[0,.806,.889],[0,.77,.859]],.011,4)
  ball(body,cream,-.046,.931,.876,.025,.017,.012)
  return {body,head,shadow,tail,eyes,ears,stripes,arms,weights,...storyTime(head,body)}
}
function duck(parent,left,front,scale,angle){
  const bird=joint(parent,left,0,front,angle)
  bird.scale.setScalar(scale)
  ball(bird,lemon,0,.141,0,.31,.257,.432)
  ball(bird,lemon,0,.417,.211,.277)
  for(const side of [-1,1]){
    ball(bird,honey,side*.258,.167,-.091,.095,.135,.229)
    ball(bird,ink,side*.185,.46,.409,.028)
  }
  ball(bird,0xff6526,0,.367,.49,.137,.049,.131)
  ball(bird,lemon,0,.232,-.34,.122,.178,.161).rotation.x=-.55
  return bird
}

function buildWorld(parent){
  let seed=2314
  const random=()=>{seed=(seed*16807)%2147483647;return seed/2147483647}
  landscape(parent,random)
  const land=group(parent,0,.56,0)
  const exhaust=cottage(land), wheel=windmill(land),blooms=garden(land),cat=kitten(land)
  gym(land);dock(land);mailbox(land)
  for(const entry of [[-3.71,-.712,.864,0],[-3.14,-1.69,1.108,1],[-2.55,-2.53,.844,2],[.465,-2.82,.608,2],[3.15,-1.46,1.07,0],[4.02,-.56,.795,1],[3.5,.03,.52,1],[-.15,-2.59,1.14,2]])tree(land,...entry)
  for(const [left,front,amount] of [[-3.69,-1.93,7],[.24,-1.37,6],[-1.28,3.04,4],[3.69,.23,3]]){
    const fence=group(land,left,0,front,left<-3?1.03:left<0?.28:left>2?-.576:0)
    for(let index=0;index<amount;index++)box(fence,cream,.364*index,.264,0,.222,.569,.085,.042)
    for(const high of [.135,.407])box(fence,0xf5c977,amount*.167-.147,high,-.077,.366*amount,.096,.076)
  }
  for(const entry of [[-3.07,1.996,snow],[-2.539,2.36,0xff4b31],[.157,2.964,snow],[.59,2.661,0xff8fa1],[.6,-.698,lemon],[2.651,-.25,snow],[3.208,-.128,lemon],[-2.176,.03,0xff6d32],[-4.364,.075,snow],[-.476,3.249,lemon],[3.726,1.679,0xff7560]])flowers(land,...entry)
  for(const [left,front] of [[-4.15,-.858],[-1.032,-3.02],[1.09,-2.316],[3.85,-.206],[2.32,-.85],[.692,-1.421],[-3.676,1.966]]){
    shade(land,left,.011,front,1.08,.63,.24)
    for(let count=0;count<5;count++)ball(land,foliage[count],left+cos(count*1.6)*.319,.186,front+sin(count*1.6)*.21,.264+random()*.211,.197+random()*.358,.327,12)
  }
  const sea=group(parent,0,-.268,0)
  for(let count=0;count<138;count++){
    const angle=tau*random(),radius=5.48+random()*3.38
    const left=radius*cos(angle),front=.806*radius*sin(angle)
    if(Math.abs(left)>7.36||front>6.76)continue
    fleck(sea,count%3===0?0xaffbfa:0xf0fff6,left,0,front,.042+.157*random(),.037)
  }
  for(const [left,front,size] of [[-5.4,-1.43,.55],[-5.865,-1.03,.311],[5.3,1.668,.511],[5.78,1.333,.298],[-.55,4.497,.305],[-.893,4.56,.184],[4.328,2.924,.199]]){
    ball(sea,0x739c9e,left,.027,front,size,size*.53,size*.86,9)
    ball(sea,0xbdfff4,left,-.102,front,size*1.31,.085,size*1.16,14)
  }
  const birds=[duck(sea,-3.61,3.881,.933,-.991),duck(sea,-2.67,4.39,.6,-1.229),duck(sea,-1.98,4.797,.489,-1.266)]
  for(const bird of birds){
    const ripple=ring(bird,0xe3fff7,0,.017,0,.5,.021)
    ripple.rotation.x=PI/2
    ripple.scale.y=1.36
  }
  const coatMeshes=[]
  flatten(parent);batch(parent,coatMeshes)
  // 烟团形状、材质相同，仅变换位置和大小，一次绘制全部实例。
  const smoke=new Three.InstancedMesh(new Three.SphereGeometry(1,10,7),new Three.MeshStandardMaterial({color:snow}),4)
  smoke.frustumCulled=false
  parent.add(smoke)
  return {exhaust,wheel,blooms,cat,birds,smoke,coatMeshes}
}

function eveningLights(root){
  const evening=group(root)
  const windows=group(evening,-1.56,.56,-1.38,.35)
  const lamp=new Three.MeshBasicMaterial({color:0xffcc59})
  const pane=(shape,across,up,front,angle=0)=>{
    const glass=new Three.Mesh(shape,lamp)
    glass.position.set(across,up,front);glass.rotation.y=angle
    windows.add(glass)
  }
  pane(new Three.CircleGeometry(.27,32),0,2.38,1.15)
  pane(new Three.CircleGeometry(.143,28),-.42,1.26,1.26)
  const square=new Three.PlaneGeometry(.621,.694)
  pane(square,.67,1.04,1.194);pane(square,-1.474,1.04,-.1,-PI/2)
  const texture=document.createElement('canvas')
  texture.width=texture.height=96
  const brush=texture.getContext('2d'),fade=brush.createRadialGradient(48,48,0,48,48,48)
  for(const [stop,opacity] of [[0,1],[.15,.82],[.42,.34],[1,0]])fade.addColorStop(stop,`rgba(255,255,255,${opacity})`)
  brush.fillStyle=fade;brush.fillRect(0,0,96,96)
  const map=new Three.CanvasTexture(texture)
  const glow=(parent,left,up,front,diameter,alpha)=>{
    const star=new Three.Sprite(new Three.SpriteMaterial({map,color:0xffb531,opacity:alpha,transparent:true,blending:Three.AdditiveBlending,depthWrite:false}))
    star.position.set(left,up,front);star.scale.setScalar(diameter);parent.add(star)
    return star
  }
  glow(windows,0,2.38,1.37,2.26,.61);glow(windows,-.42,1.26,1.42,1.56,.49)
  glow(windows,.67,1.04,1.372,2.45,.52);glow(windows,-1.65,1.04,-.1,2.35,.65)
  const glowbugs=[]
  for(const [left,up,front] of [[-4.48,1.95,.48],[-3.22,2.22,1.53],[-2.95,1.37,2.39],[-1.36,1.89,2.86],[-4.69,2.66,-1.63],[-2.49,3.08,.6],[1.95,2.06,1.96],[2.72,1.74,.16],[3.83,2.37,.99],[4.8,1.76,.36],[4.13,3.57,-1.9],[1.37,1.36,3.17]]){
    const bug=group(evening,left,up,front)
    bug.add(new Three.Mesh(form('spark',()=>new Three.SphereGeometry(.039,7,6)),lamp))
    const spark=glow(bug,0,0,0,.51,.82)
    glowbugs.push({bug,left,up,spark})
  }
  return {evening,glowbugs}
}
const pins={weekly:[-1.32,4.16,-1.52],sport:[3.266,1.649,1.29],todo:[-3.754,1.906,.687],note:[-1.9,1.79,2.53],pet:[.14,2.372,.928],ducks:[-2.78,.21,4.31]}
export function mountScene(canvas,options){
  const stage=canvas.parentElement
  const listeners=new AbortController()
  const listen=(node,type,handler,capture=false)=>node.addEventListener(type,handler,{capture,signal:listeners.signal})
  let animation, lost=false
  // 显存紧张时先尝试关闭多重采样，仍保留可交互的 3D 场景。
  const gl=canvas.getContext('webgl2',{antialias:true,alpha:true,preserveDrawingBuffer:false,powerPreference:'low-power'})
    || canvas.getContext('webgl2',{antialias:false,alpha:true})
  if(!gl){stage.classList.add('still');canvas.tabIndex=-1;canvas.setAttribute('aria-label','猫屿静态预览');return}
  const renderer=new Three.WebGLRenderer({canvas,context:gl,alpha:true,antialias:true})
  let shaderFailed=false
  renderer.debug.onShaderError=()=>{shaderFailed=true}
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=Three.PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  const scene=new Three.Scene(),root=group(scene)
  const camera=new Three.OrthographicCamera(-7.55,7.55,5.025,-5.025,.1,90)
  const reach=31,tilt=.532
  camera.position.set(0,.89+sin(tilt)*reach,cos(tilt)*reach)
  camera.lookAt(0,.89,0)
  camera.updateMatrixWorld()
  const hemisphere=new Three.HemisphereLight(0xfffaff,0xffddc8,1.81)
  const sun=new Three.DirectionalLight(0xfff2cd,2.12)
  sun.position.set(-5,11,5)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-6.45,right:6.45,top:6.45,bottom:-6.45,near:.4,far:32})
  sun.shadow.camera.updateProjectionMatrix()
  const compact=matchMedia('(max-width: 900px)')
  sun.shadow.normalBias=.017
  sun.shadow.bias=-.00034
  const rim=new Three.DirectionalLight(0xfff7e2,1.54)
  rim.position.set(4,6,-7)
  scene.add(hemisphere,sun,rim)
  const {exhaust,wheel,blooms,cat,birds,smoke,coatMeshes}=buildWorld(root)
  const puff=new Three.Matrix4()
  // 合并静态节点后，脚底高度已经包含草地的高度。
  const ground=cat.body.position.y
  let currentCoat=catCoat().id,animated=options.motion
  const {evening,glowbugs}=eveningLights(root)
  const targetPins=Object.entries({...pins,windmill:wheel.position.toArray()}).map(([name,point])=>[stage.querySelector(`[data-pin="${name}"]`),new Three.Vector3(...point)])
  let angle=0,goal=0,start=null,last=0,elapsed=0,petTime=-10,refreshLight=true,night=false,visible=true,active=false,reading=false,resting=false,dragged=false
  let lookX=0,lookY=0,lookTargetX=0,lookTargetY=0,spin=0,lastAt=0
  let nuzzle=0,gust=0,duckTime=-10
  let pendingWidth=0
  // 动画关闭、页面隐藏或场景离屏时停止申请帧。
  function redraw(){
    if(!animation&&!lost&&visible&&!document.hidden)animation=requestAnimationFrame(frame)
  }
  const resizeShadow=()=>{
    sun.shadow.map?.dispose()
    sun.shadow.map=null
    sun.shadow.mapSize.setScalar(compact.matches?512:1024)
    refreshLight=true
    redraw()
  }
  resizeShadow()
  listen(compact,'change',resizeShadow)
  const repaint=()=>{
    const rect=stage.getBoundingClientRect()
    if(!rect.width)return
    pendingWidth=Math.max(320,Math.min(1860,Math.ceil(rect.width*Math.max(1.48,Math.min(devicePixelRatio,2))/64)*64))
    if(pendingWidth!==canvas.width){refreshLight=true;redraw()}
  }
  const onResize=new ResizeObserver(repaint);onResize.observe(stage)
  // Safari 从后台、页面缓存或隐藏的游戏底层恢复时，旧画布可能已被清空。
  function resume(){
    cancelAnimationFrame(animation)
    animation=0
    if(!visible||document.hidden)return
    refreshLight=true
    repaint()
    redraw()
  }
  const onVisibility=new IntersectionObserver(entries=>{
    visible=entries[entries.length-1].isIntersecting
    resume()
  });onVisibility.observe(stage)
  listen(document,'visibilitychange',resume)
  listen(window,'pageshow',resume)
  repaint()
  const projected=new Three.Vector3(),vertical=new Three.Vector3(0,1,0)
  const placePins=()=>{
    for(const [marker,position] of targetPins){
      if(!marker)continue
      const point=projected.copy(position).applyAxisAngle(vertical,angle).project(camera)
      marker.style.left=`${(point.x+1)*50}%`
      marker.style.top=`${(1-point.y)*50}%`
    }
  }
  listen(stage,'pointerdown',event=>{
    if(event.button!==0||!event.isPrimary)return
    dragged=false
    spin=0
    lastAt=event.timeStamp||performance.now()
    start={offset:event.clientX,angle,id:event.pointerId,pet:event.target.closest('[data-pin="pet"]'),since:lastAt}
    event.target.closest('button,canvas')?.setPointerCapture(event.pointerId)
  })
  listen(stage,'pointermove',event=>{
    if(options.motion&&event.pointerType==='mouse'){
      const rect=stage.getBoundingClientRect()
      lookTargetX=Three.MathUtils.clamp((event.clientX-rect.left)/rect.width*2-1,-1,1)
      lookTargetY=Three.MathUtils.clamp((event.clientY-rect.top)/rect.height*2-1,-1,1)
    }
    if(!start||event.pointerId!==start.id)return
    if(Math.abs(event.clientX-start.offset)>5)dragged=true
    if(!dragged)return
    const next=Three.MathUtils.clamp(start.angle+(event.clientX-start.offset)*2.86/canvas.clientWidth,-.94,.94)
    const stamp=event.timeStamp||performance.now(),step=Math.max(.008,(stamp-lastAt)*.001)
    spin=options.motion?Three.MathUtils.clamp((next-goal)/step,-7,7):0
    goal=next
    lastAt=stamp
    redraw()
  })
  listen(stage,'pointerleave',()=>{lookTargetX=lookTargetY=0})
  listen(stage,'click',event=>{
    if(dragged&&event.detail){event.preventDefault();event.stopPropagation()}
    dragged=false
  },true)
  const end=event=>{
    if(start?.id!==event.pointerId)return
    const recent=(event.timeStamp||performance.now())-lastAt<120
    if(event.type==='pointercancel'||!dragged||!recent||!options.motion)spin=0
    else spin*=.45
    start=null
    if(event.pointerType!=='mouse'){lookTargetX=lookTargetY=0}
  }
  listen(stage,'pointerup',end);listen(stage,'pointercancel',end)
  function frame(now){
    animation=0
    if(lost||!visible||document.hidden)return
    if(options.motion){
      redraw()
      if(now-last<(start||Math.abs(spin)>.002?16:32))return
    }
    const delta=Math.min(.12,(now-last)*.001)
    last=now
    if(animated!==options.motion){
      animated=options.motion
      spin=lookX=lookY=lookTargetX=lookTargetY=0
      petTime=duckTime=-10
      elapsed=gust=nuzzle=0
      refreshLight=true
    }
    if(!start&&animated&&Math.abs(spin)>.002){
      const next=Three.MathUtils.clamp(goal+spin*delta,-.94,.94)
      if(next===goal)spin=0
      else {goal=next;spin*=Math.exp(-5.5*delta)}
    }
    const coatChanged=options.coat!==currentCoat
    if(coatChanged){
      currentCoat=options.coat
      const coat=catCoat(currentCoat)
      paintCat(coatMeshes,coat)
      cat.stripes.visible=coat.stripe!==coat.left
    }
    const moving=Math.abs(angle-goal)>.001||Math.abs(spin)>.002
    const training=options.page==='sport'||options.page==='atlas'
    const studying=['weekly','read','hot','note','timeline'].includes(options.page)
    const changes=training!==active||night!==options.night||options.flowers!==options.grown||reading!==studying||resting!==options.focus
    if(!animated&&!moving&&!changes&&!refreshLight&&!coatChanged)return
    if(animated){
      elapsed+=delta
      lookX=Three.MathUtils.damp(lookX,lookTargetX,6,delta)
      lookY=Three.MathUtils.damp(lookY,lookTargetY,6,delta)
      const stroking=start?.pet&&!dragged&&now-start.since>260
      nuzzle=Three.MathUtils.damp(nuzzle,stroking?1:0,9,delta)
    }
    if(changes||refreshLight){
      active=training;night=options.night;options.grown=options.flowers;reading=studying;resting=options.focus
      evening.visible=night
      cat.book.visible=cat.glasses.visible=reading
      hemisphere.color.setHex(night?0xb1caff:0xfffaff)
      hemisphere.groundColor.setHex(night?0xaa83cc:0xffddc8)
      hemisphere.intensity=night?1.22:1.81
      sun.color.setHex(night?0xbecaff:0xfff2cd);sun.intensity=night?1.36:2.12
      rim.color.setHex(night?0x9bddff:0xfff7e2)
    }
    angle=moving&&animated?Three.MathUtils.damp(angle,goal,10,delta):goal
    root.rotation.y=angle
    if(night)glowbugs.forEach(({bug,left,up,spark},index)=>{
      const phase=elapsed*1.54+index*2.47
      bug.position.y=up+.184*sin(phase);bug.position.x=left+.19*cos(phase*.78)
      spark.material.opacity=.61+.32*cos(phase*1.43)
    })
    if(moving||refreshLight)placePins()
    const jump=elapsed-petTime
    const leap=jump<.61?Math.max(0,sin(jump*PI/.61)):0
    const happy=jump>=0&&jump<1.2?sin(jump*PI/1.2):0
    const breathe=sin(elapsed*2.1)
    cat.body.position.y=ground+leap*.663
    cat.shadow.scale.setScalar(1-leap*.174)
    cat.head.position.y=1.86+.028*breathe-.07*nuzzle
    cat.head.rotation.x=(reading?-.128+.074*sin(elapsed*1.64):-.248)+lookY*.045-.14*nuzzle
    cat.book.position.y=.799+.04*breathe
    cat.book.rotation.x=.17+.06*sin(elapsed*1.54)
    cat.halves.forEach((leaf,index)=>leaf.rotation.y=(index?1:-1)*(.482+.07*breathe))
    cat.head.rotation.z=(jump>=0&&jump<1?sin(jump*7.6)*.13:.051*sin(elapsed*1.18))+happy*.04*sin(jump*5.2)+nuzzle*(.18+.06*sin(elapsed*5))
    cat.head.rotation.y=.109*sin(elapsed*.97)-angle*.32+lookX*.15
    const flick=jump>=0&&jump<.55?sin(jump*34)*.14*(1-jump/.55):0
    for(const ear of cat.ears)ear.node.rotation.z=ear.base+ear.side*(.025*sin(elapsed*1.25+ear.side)+flick)
    const wag=1+happy*.55+nuzzle*.28
    cat.tail.rotation.z=.224*wag*sin(elapsed*2.76+happy*1.2)
    cat.tail.rotation.y=.22*wag*sin(elapsed*2.76+.879+happy*1.2)
    const shut=options.focus?.85:Math.pow(Math.max(0,sin(elapsed*1.69-.39)),150)
    for(const {node:eye,side} of cat.eyes){
      eye.scale.y=Math.max(.14,1-Math.max(shut*.92,happy*.68,nuzzle*.92))
      eye.rotation.y=side*.265+lookX*.18
      eye.rotation.x=-lookY*.12
    }
    cat.arms.forEach((arm,index)=>{
      const side=index?1:-1
      cat.weights[index].visible=training
      arm.rotation.z=side*(training?1.641-.798*cos(elapsed*3.665):reading?.194:.184+leap*1.817+.064*breathe)
      arm.rotation.x=training?-.43:reading?-1.061-.066*breathe:-.267
      cat.weights[index].rotation.z=-arm.rotation.z
    })
    // 风车、烟和花同时感受阵风，松开后自然回落到原速。
    gust*=Math.exp(-1.64*delta)
    wheel.rotation.z=animated?wheel.rotation.z-(.692+gust*9)*delta:.479
    for(let index=0;index<smoke.count;index++){
      const cycle=(elapsed*.353+index*.25)%1
      const size=Math.max(.01,sin(PI*cycle)*1.044)
      puff.makeScale(.17*size,.138*size,.147*size)
      puff.setPosition(exhaust.x+(.852+gust*.72)*cycle**2,exhaust.y+1.57*cycle,exhaust.z)
      smoke.setMatrixAt(index,puff)
    }
    smoke.instanceMatrix.needsUpdate=true
    birds.forEach((bird,index)=>{
      // 小鸭按队列先后点头，水波仍贴在海面附近。
      const phase=Three.MathUtils.clamp((elapsed-duckTime-index*.19)/.72,0,1)
      const nod=sin(phase*PI)
      bird.position.y=.029*sin(elapsed*2.841+index)
      bird.position.x=[-3.61,-2.67,-1.98][index]+.432*sin(elapsed*.692-index*.282)
      bird.rotation.x=nod*.32*sin(phase*tau)
      bird.rotation.z=.082*sin(elapsed*2.137+index)+nod*.16
    })
    blooms.forEach((bloom,index)=>{
      const grown=index<Math.round(options.flowers*8)
      const desired=grown?1.166:.416
      bloom.scale.setScalar(options.motion?Three.MathUtils.damp(bloom.scale.x,desired,7,delta):desired)
      bloom.rotation.z=sin(elapsed*2+index)*.113-gust*.48
    })
    renderer.shadowMap.needsUpdate=refreshLight||moving||changes||coatChanged||jump<.75
    if(pendingWidth&&pendingWidth!==canvas.width)renderer.setSize(pendingWidth,Math.floor(pendingWidth/1.5025),false)
    try {
      renderer.render(scene,camera)
    } catch {
      showPreview()
      return
    }
    if(shaderFailed||gl.isContextLost())return showPreview()
    refreshLight=false
    if(!stage.classList.contains('ready')){
      stage.classList.add('ready')
      stage.classList.remove('still')
    }
  }
  function showPreview(){
    lost=true
    cancelAnimationFrame(animation)
    animation=0
    stage.classList.remove('ready')
    stage.classList.add('still')
    for(const [marker] of targetPins)marker?.removeAttribute('style')
  }
  listen(canvas,'webglcontextlost',event=>{event.preventDefault();showPreview()})
  listen(canvas,'webglcontextrestored',()=>{lost=false;shaderFailed=false;resume()})
  return {
    redraw,
    reset(){spin=goal=0;redraw()},
    rotate(step){spin=0;goal=Three.MathUtils.clamp(goal+step,-.94,.94);redraw()},
    pet(){if(animated)petTime=elapsed-(nuzzle>.25?.65:0)},
    blow(){if(animated)gust=1},
    callDucks(){if(animated)duckTime=elapsed},
    destroy(){
      cancelAnimationFrame(animation)
      listeners.abort()
      onResize.disconnect()
      onVisibility.disconnect()
      const resources=new Set(forms.values())
      scene.traverse(node=>{
        if(node.isInstancedMesh)resources.add(node)
        if(node.geometry)resources.add(node.geometry)
        if(node.material)resources.add(node.material)
        if(node.material?.map)resources.add(node.material.map)
      })
      for(const resource of resources)resource.dispose()
      forms.clear()
      sun.shadow.dispose()
      renderer.dispose()
    }
  }
}
