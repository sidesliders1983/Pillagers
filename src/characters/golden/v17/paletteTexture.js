import * as THREE from 'three';

export function paletteTexture(atlas,colorSpace=THREE.SRGBColorSpace){
  const pixels=Uint8Array.from(atob(atlas.pixels),c=>c.charCodeAt(0));
  const rgba=new Uint8Array(4*pixels.length);
  for(let i=0;i<pixels.length;i++){
    const c=3*pixels[i];
    rgba[4*i]=atlas.palette[c];rgba[4*i+1]=atlas.palette[c+1];rgba[4*i+2]=atlas.palette[c+2];rgba[4*i+3]=255;
  }
  const map=new THREE.DataTexture(rgba,atlas.width,atlas.height,THREE.RGBAFormat);
  map.flipY=false;map.colorSpace=colorSpace;map.magFilter=map.minFilter=THREE.LinearFilter;
  map.generateMipmaps=false;map.needsUpdate=true;
  return map;
}
