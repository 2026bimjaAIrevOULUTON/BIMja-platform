// Three r187 emits the optional identity swizzle string. Earlier WebGPU implementations
// expose an incompatible draft descriptor. Omitting identity is semantically equivalent.
// Wrap only textures allocated by this disposable device; never change global prototypes.
export function portableTextureViews(device) {
 const create=device.createTexture.bind(device);
 device.createTexture=descriptor=>{const texture=create(descriptor),view=texture.createView.bind(texture);
  texture.createView=descriptor=>{if(descriptor?.swizzle==='rgba'){const {swizzle,...identity}=descriptor;return view(identity);}return view(descriptor);};
  return texture;
 };
 return device;
}
