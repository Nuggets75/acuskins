// Port of FAF's high-fidelity unit shaders (effects/mesh.fx: PBR, PBR_UEF,
// PBR_Aeon, PBR_Cybran, PBR_Seraphim) to GLSL, so the preview shows what the
// game will draw from the same textures. Skinning is rigid, one bone per vertex.
import * as THREE from 'three';
import type { FactionKey } from '../lib/acu';

export const MAX_BONES = 48;

const vertex = /* glsl */ `
precision highp float;
in vec3 position;
in vec3 normal;
in vec3 tangent3;
in vec3 binormal3;
in vec2 uv;
in float boneIndex;
uniform mat4 modelMatrix;
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
uniform vec3 cameraPosition;
uniform mat4 bones[${MAX_BONES}];
uniform float boneVisible[${MAX_BONES}];
out vec2 vUv;
out vec3 vNormal;
out vec3 vTangent;
out vec3 vBinormal;
out vec3 vView;
out float vVisible;
void main() {
  int bi = int(boneIndex + 0.5);
  mat4 bm = bones[bi];
  vVisible = boneVisible[bi];
  vec4 wp = modelMatrix * bm * vec4(position, 1.0);
  mat3 nm = mat3(modelMatrix) * mat3(bm);
  // like the game: tangent / binormal are not normalised on their own (some
  // stock vertices have zero-length tangents), only the final normal is
  vNormal = nm * normal;
  vTangent = nm * tangent3;
  vBinormal = nm * binormal3;
  vView = cameraPosition - wp.xyz;
  vUv = uv;
  gl_Position = projectionMatrix * viewMatrix * wp;
  if (vVisible < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const fragment = /* glsl */ `
precision highp float;
in vec2 vUv;
in vec3 vNormal;
in vec3 vTangent;
in vec3 vBinormal;
in vec3 vView;
in float vVisible;
uniform sampler2D albedoMap;
uniform sampler2D specularMap;
uniform sampler2D normalsMap;
uniform samplerCube envMap;
uniform float envMaxLod;
uniform vec3 teamColor;
uniform vec3 sunDirection;
uniform vec3 sunDiffuse;
uniform vec3 sunAmbient;
uniform float lightMultiplier;
uniform vec3 shadowFill;
uniform int faction; // 0 uef 1 aeon 2 cybran 3 seraphim
uniform int viewMode; // 0 shaded 1 albedo 2 team colour mask 3 glow
uniform vec3 highlightColor;
uniform float highlight;
layout(location = 0) out vec4 outColor;

const float PI = 3.14159265359;

float saturate1(float x) { return clamp(x, 0.0, 1.0); }
float mapRange(float v, float a, float b, float c, float d) { return (v - a) / (b - a) * (d - c) + c; }
float logisticFn(float x, float x0, float k, float L, float m) { return L / (1.0 + pow(2.71828, -k * (m * x - x0))); }

vec3 FresnelSchlick(float hDotN, vec3 F0) { return F0 + (1.0 - F0) * pow(1.0 - hDotN, 5.0); }
vec3 FresnelSchlickRoughness(float c, vec3 F0, float r) { return F0 + (max(vec3(1.0 - r), F0) - F0) * pow(clamp(1.0 - c, 0.0, 1.0), 5.0); }
float NormalDistribution(vec3 n, vec3 h, float r) {
  float a2 = r * r; float nh = max(dot(n, h), 0.0);
  float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d);
}
float GeometrySchlick(float nv, float r) { float k = (r + 1.0) * (r + 1.0) / 8.0; return nv / (nv * (1.0 - k) + k); }
float GeometrySmith(vec3 n, float nv, vec3 l, float r) { return GeometrySchlick(max(dot(n, l), 0.0), r) * GeometrySchlick(nv, r); }
vec2 EnvBRDFApprox(float roughness, float NoV) {
  const vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
  const vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
  vec4 r = roughness * c0 + c1;
  float a004 = min(r.x * r.x, exp2(-9.28 * NoV)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a004 + r.zw;
}

vec3 envSample(vec3 dir, float lod) {
  return textureLod(envMap, dir, clamp(lod, 0.0, envMaxLod)).rgb;
}

vec3 PBR(vec3 albedo, float metallic, float roughness, vec3 n, float facingSpecular, float ao) {
  vec3 v = normalize(vView);
  vec3 reflection = reflect(-v, n);
  vec3 env_reflection = envSample(reflection, roughness * envMaxLod);
  vec3 env_irradiance = envSample(n, envMaxLod * 0.6);
  vec2 brdf = EnvBRDFApprox(roughness, max(dot(n, v), 0.0));
  brdf.y *= 0.5;
  vec3 F0 = mix(vec3(facingSpecular), albedo, metallic);
  vec3 l = sunDirection;
  vec3 h = normalize(v + l);
  float nDotL = max(dot(n, l), 0.0);
  float nDotV = abs(dot(n, v)) + 0.001;
  float shadow = 1.0;
  vec3 sunLight = sunDiffuse * lightMultiplier * shadow;
  vec3 F = FresnelSchlick(max(dot(h, v), 0.0), F0);
  float NDF = NormalDistribution(n, h, roughness);
  float G = GeometrySmith(n, nDotV, l, roughness);
  vec3 reflected = (PI * NDF * G * F) / (4.0 * nDotV * nDotL + 0.0001);
  vec3 kD = (vec3(1.0) - F) * (1.0 - metallic);
  vec3 color = (kD * albedo + reflected) * sunLight * nDotL;
  vec3 kS = FresnelSchlickRoughness(nDotV, F0, roughness);
  kD = (vec3(1.0) - kS) * (1.0 - metallic);
  vec3 shadowColor = (1.0 - (sunDiffuse * shadow * nDotL + sunAmbient)) * shadowFill;
  vec3 ambient = sunAmbient * lightMultiplier + shadowColor;
  float shadowCorrection = saturate1((ambient.r + ambient.g + ambient.b) / 3.0);
  shadowCorrection = mix(shadowCorrection, 1.0, shadow * nDotL);
  env_irradiance *= shadowCorrection;
  env_reflection *= shadowCorrection;
  env_irradiance += ambient * 0.5;
  env_reflection += ambient * 0.15;
  vec3 diffuse = env_irradiance * albedo;
  vec3 specular = env_reflection * (kS * brdf.x + brdf.y);
  color += (kD * diffuse + specular) * ao;
  return color;
}

vec3 computeNormal(vec2 uv) {
  vec3 t = texture(normalsMap, uv).gaa * 2.0 - 1.0;
  vec3 nrm;
  nrm.x = t.x; nrm.y = t.y;
  nrm.z = sqrt(max(0.0, 1.0 - nrm.x * nrm.x - nrm.y * nrm.y));
  // mul(normal, float3x3(binormal, tangent, normal))
  vec3 n = nrm.x * vBinormal + nrm.y * vTangent + nrm.z * vNormal;
  float l = length(n);
  return l > 1e-6 ? n / l : normalize(vNormal);
}

vec4 PBR_UEF(vec3 albedo, vec4 specular, vec3 normal) {
  float ao = 0.5 + logisticFn(length(albedo) / sqrt(3.0), 0.1, 40.0, 0.5, 2.0);
  float tc = min(pow(specular.a * 1.1, 0.6), 1.0);
  float metallic = max(1.0 - tc * 2.2, 0.0);
  albedo = mix(albedo, albedo * 1.9, metallic);
  albedo = mix(albedo, teamColor * 0.6, tc);
  float cockpit = saturate1((specular.r - 0.65) * 3.0);
  albedo += cockpit;
  float roughness = specular.g * 0.6 + 0.35 + saturate1(pow(specular.a * 3.7, 0.6)) * 0.3;
  roughness += cockpit - specular.b * 3.0;
  roughness = saturate1(1.0 - roughness);
  vec3 color = PBR(albedo, metallic, roughness, normal, 0.04, ao);
  float emission = specular.b * 0.8;
  color += emission * albedo;
  return vec4(color, emission);
}

vec4 PBR_Aeon(vec3 albedo, vec4 specular, vec3 normal) {
  float fullTeamColor = saturate1(specular.a * 2.5);
  float metallic = 0.0;
  if (specular.r < 0.4) metallic = saturate1(mapRange(specular.r, 0.2267, 0.3643, 0.0, 1.0));
  else metallic = min(max(mapRange(specular.r, 0.4129, 0.5384, 1.0, 0.0), 0.3), 1.0);
  metallic = saturate1(metallic - fullTeamColor);
  if (specular.g < 0.45) specular.g = 0.022 * (exp(6.0 * specular.g) - 1.0) + 0.023 + specular.a * 0.2;
  else specular.g = 0.762 * specular.g - 0.014;
  float teamcolorBorder = saturate1(mapRange(specular.a, 0.54, 0.6, 0.0, 1.0));
  float darkAreas = saturate1(saturate1(mapRange(specular.r, 0.3, 0.44, 1.0, 0.0)) - length(albedo));
  float roughness = mix(specular.g, 0.03, teamcolorBorder);
  roughness = saturate1(roughness + darkAreas);
  albedo *= (specular.r + 0.3) * 1.25;
  albedo = pow(max(albedo, vec3(0.0)), vec3(1.0 - metallic * 0.95));
  albedo = mix(albedo, teamColor * specular.a * 0.4, fullTeamColor);
  float specularAmount = mix(0.08, 0.0, darkAreas);
  specularAmount = mix(specularAmount, 0.04, fullTeamColor);
  vec3 color = PBR(albedo, metallic, roughness, normal, specularAmount, 1.0);
  vec3 emission = vec3(specular.b) + specular.a * teamColor * 0.5;
  color += emission;
  return vec4(color, specular.b + specular.a * 0.13);
}

vec4 PBR_Cybran(vec3 albedo, vec4 specular, vec3 normal) {
  float metallic = saturate1(specular.r + saturate1(specular.g - 0.1) * 0.87 - specular.a * 2.2);
  float roughness = mix(0.8 * (1.0 - specular.g), mix(0.5, 0.25, specular.g), metallic);
  albedo += specular.r * 0.1;
  albedo = min(mix(albedo, albedo * 2.3, pow(metallic, 2.5)), vec3(0.9));
  albedo = mix(albedo, teamColor, specular.a);
  vec3 color = PBR(albedo, metallic, roughness, normal, 0.04, 1.0);
  float emission = pow(max(specular.b - 0.04, 0.0), 0.5);
  color += emission * albedo;
  return vec4(color, min(emission, 0.3));
}

vec4 PBR_Seraphim(vec4 albedo, vec4 specular, vec3 normal) {
  float NdotV = saturate1(dot(normalize(vView), normal));
  NdotV = 2.0 * pow(NdotV, 6.0) - 2.0 * NdotV + 1.5;
  vec3 tc = NdotV * teamColor;
  vec3 whiteness = clamp(albedo.rgb - vec3(0.4), 0.0, 1.0);
  albedo.rgb = (albedo.bbg + vec3(0.4, 0.43, 0.47)) * 0.8;
  albedo.rgb = mix(albedo.rgb, tc, albedo.a);
  float metallic = 1.0;
  float roughness = saturate1((1.0 - pow(specular.g, 0.5) + 0.3) * 0.7);
  vec3 color = PBR(albedo.rgb, metallic, roughness, normal, 0.04, 1.0);
  color = mix(color, tc * 0.5, albedo.a - 0.2);
  vec3 emission = vec3(saturate1(specular.b - 0.1)) + tc * albedo.a + whiteness * 1.5;
  float mask = saturate1(saturate1(specular.b * 2.0) - albedo.a);
  color = mix(color, vec3(specular.b * 2.0), mask);
  color += emission * albedo.rgb;
  float tcGlow = albedo.a * (1.0 - (teamColor.r + teamColor.g + teamColor.b) / 3.0) * 0.06;
  return vec4(color, saturate1(specular.b - 0.1) * 0.4 + tcGlow + whiteness.r * 0.1);
}

void main() {
  if (vVisible < 0.5) discard;
  vec4 albedo = texture(albedoMap, vUv);
  vec4 specular = texture(specularMap, vUv);
  vec3 n = computeNormal(vUv);
  if (!gl_FrontFacing) n = -n;
  vec4 c;
  if (faction == 0) c = PBR_UEF(albedo.rgb, specular, n);
  else if (faction == 1) c = PBR_Aeon(albedo.rgb, specular, n);
  else if (faction == 2) c = PBR_Cybran(albedo.rgb, specular, n);
  else c = PBR_Seraphim(albedo, specular, n);
  if (viewMode == 1) c = vec4(albedo.rgb, 0.0);
  else if (viewMode == 2) c = vec4(vec3(faction == 3 ? albedo.a : specular.a), 0.0);
  else if (viewMode == 3) c = vec4(vec3(specular.b), 0.0);
  c.rgb = mix(c.rgb, highlightColor, highlight);
  outColor = vec4(c.rgb, clamp(c.a, 0.0, 1.0));
}
`;

export const FACTION_INDEX: Record<FactionKey, number> = { uef: 0, aeon: 1, cybran: 2, seraphim: 3 };

export function makeEnvMap(): THREE.CubeTexture {
  // Neutral outdoor gradient: bright hazy sky, darker greenish-brown ground.
  const size = 128;
  const faces: HTMLCanvasElement[] = [];
  const dirs = [
    [1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1],
  ];
  const sky = [0.62, 0.68, 0.74], horizon = [0.55, 0.55, 0.52], ground = [0.16, 0.17, 0.12];
  for (let f = 0; f < 6; f++) {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d')!;
    const img = ctx.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const a = (x + 0.5) / size * 2 - 1, b = (y + 0.5) / size * 2 - 1;
      let d: number[];
      switch (f) {
        case 0: d = [1, -b, -a]; break;
        case 1: d = [-1, -b, a]; break;
        case 2: d = [a, 1, b]; break;
        case 3: d = [a, -1, -b]; break;
        case 4: d = [a, -b, 1]; break;
        default: d = [-a, -b, -1];
      }
      const l = Math.hypot(d[0], d[1], d[2]);
      const up = d[1] / l;
      let col: number[];
      if (up > 0) { const t = Math.pow(up, 0.6); col = horizon.map((h, i) => h + (sky[i] - h) * t); }
      else { const t = Math.pow(-up, 0.4); col = horizon.map((h, i) => h + (ground[i] - h) * t); }
      // soft sun hotspot
      const sd = [0.45, 0.75, 0.5];
      const sl = Math.hypot(sd[0], sd[1], sd[2]);
      const dot = (d[0] * sd[0] + d[1] * sd[1] + d[2] * sd[2]) / (l * sl);
      const sun = Math.pow(Math.max(0, dot), 64) * 0.8;
      const o = (y * size + x) * 4;
      img.data[o] = Math.min(255, (col[0] + sun) * 255);
      img.data[o + 1] = Math.min(255, (col[1] + sun) * 255);
      img.data[o + 2] = Math.min(255, (col[2] + sun * 0.9) * 255);
      img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    faces.push(c);
    void dirs;
  }
  const tex = new THREE.CubeTexture(faces);
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function makeAcuMaterial(env: THREE.CubeTexture): THREE.RawShaderMaterial {
  const bones: THREE.Matrix4[] = [];
  for (let i = 0; i < MAX_BONES; i++) bones.push(new THREE.Matrix4());
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: vertex,
    fragmentShader: fragment,
    side: THREE.DoubleSide,
    uniforms: {
      albedoMap: { value: null },
      specularMap: { value: null },
      normalsMap: { value: null },
      envMap: { value: env },
      envMaxLod: { value: 7 },
      teamColor: { value: new THREE.Color(0.9, 0.2, 0.1) },
      sunDirection: { value: new THREE.Vector3(0.45, 0.75, 0.5).normalize() },
      sunDiffuse: { value: new THREE.Color(1.2, 1.15, 1.05) },
      sunAmbient: { value: new THREE.Color(0.28, 0.3, 0.33) },
      lightMultiplier: { value: 1.35 },
      shadowFill: { value: new THREE.Color(0.0, 0.0, 0.0) },
      faction: { value: 0 },
      viewMode: { value: 0 },
      bones: { value: bones },
      boneVisible: { value: new Array(MAX_BONES).fill(1) },
      highlightColor: { value: new THREE.Color(1, 0.8, 0.2) },
      highlight: { value: 0 },
    },
  });
}
