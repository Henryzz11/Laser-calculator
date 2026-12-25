const state = {
  activeCalculator: null,
  telescopeSpacingMode: "auto",
  telescopeSignature: "",
};

function numberValue(id) {
  const value = Number(document.querySelector(`#${id}`).value);
  return Number.isFinite(value) ? value : NaN;
}

function setText(id, value, unit = "") {
  document.querySelector(`#${id}`).textContent = value === null ? "--" : `${value}${unit}`;
}

function fmt(value, digits = 3) {
  if (!Number.isFinite(value)) return "--";
  const abs = Math.abs(value);
  if (abs !== 0 && (abs < 0.001 || abs >= 100000)) {
    return value.toExponential(2);
  }
  return Number(value.toPrecision(digits)).toString();
}

function degToRad(value) {
  return (value * Math.PI) / 180;
}

function radToDeg(value) {
  return (value * 180) / Math.PI;
}

function showHome() {
  state.activeCalculator = null;
  const shell = document.querySelector(".calculator-shell");
  shell?.classList.add("home-mode");
  shell?.classList.remove("detail-mode");
  document.querySelectorAll(".calc-tab").forEach((button) => {
    button.classList.remove("active");
  });
  document.querySelectorAll(".calc-panel").forEach((panel) => {
    panel.classList.remove("active");
  });
}

function setBeamModeTabState(name) {
  document.querySelectorAll(".beam-mode-tab").forEach((button) => {
    const active = button.dataset.calculatorTarget === name;
    button.classList.toggle("active", active);
    button.setAttribute("aria-pressed", active ? "true" : "false");
  });
}

function switchCalculator(name) {
  state.activeCalculator = name;
  const shell = document.querySelector(".calculator-shell");
  shell?.classList.remove("home-mode");
  shell?.classList.add("detail-mode");
  document.querySelectorAll(".calc-tab").forEach((button) => {
    button.classList.toggle("active", button.dataset.calculator === name);
  });
  document.querySelectorAll(".calc-panel").forEach((panel) => {
    panel.classList.toggle("active", panel.id === `calc-${name}`);
  });
  setBeamModeTabState(name);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function powerToW(value, unit) {
  if (unit === "w") return value;
  if (unit === "mw") return value / 1000;
  return value / 1000000;
}

function updatePer() {
  const pMax = numberValue("powMax");
  const pMin = numberValue("powMin");
  const maxUnit = document.querySelector("#powMaxUnit")?.value || "mw";
  const minUnit = document.querySelector("#powMinUnit")?.value || "mw";
  if (pMax <= 0 || pMin <= 0) {
    ["powRatioDb", "powRatioLinear", "powMinMax", "powDelta"].forEach((id) => setText(id, null));
    return;
  }

  const pMaxW = powerToW(pMax, maxUnit);
  const pMinW = powerToW(pMin, minUnit);
  if (pMaxW <= 0 || pMinW <= 0) {
    ["powRatioDb", "powRatioLinear", "powMinMax", "powDelta"].forEach((id) => setText(id, null));
    return;
  }

  const ratio = pMaxW / pMinW;
  const ratioDb = 10 * Math.log10(ratio);
  const minMaxPercent = (pMinW / pMaxW) * 100;
  const deltaMw = (pMaxW - pMinW) * 1000;

  setText("powRatioDb", fmt(ratioDb, 5), " dB");
  setText("powRatioLinear", `${fmt(ratio, 5)}:1`);
  setText("powMinMax", fmt(minMaxPercent, 5), " %");
  setText("powDelta", fmt(deltaMw, 5), " mW");
}

const SPEED_OF_LIGHT = 299792458;
const PLANCK_CONSTANT = 6.62607015e-34;

// Circular, weakly guiding step-index fiber. LP_01 has no cutoff.
const LP_MODES = [{ l: 0, m: 1, cutoff: 0 }];
LP_BESSEL_ZEROS.forEach((zeros, order) => {
  zeros.forEach((cutoff, index) => {
    LP_MODES.push({ l: order + 1, m: index + 1, cutoff });
    if (order === 1) LP_MODES.push({ l: 0, m: index + 2, cutoff });
  });
});
LP_MODES.sort((a, b) => a.cutoff - b.cutoff || a.l - b.l);
const LP_CUTOFF_TOLERANCE = 1e-9;

function calculateVNumber(diameterUm, na, wavelengthNm) {
  if (![diameterUm, na, wavelengthNm].every((value) => Number.isFinite(value) && value > 0)) return null;
  const v = Math.PI * diameterUm * na / (wavelengthNm / 1000);
  if (!Number.isFinite(v) || v <= 0) return null;
  const complete = v <= LP_MAX_V;
  // Within numerical tolerance, report a higher-order mode as at cutoff, not guided.
  const modes = complete ? LP_MODES.filter((mode) => mode.cutoff === 0 || v - mode.cutoff > LP_CUTOFF_TOLERANCE) : [];
  const atCutoff = complete ? LP_MODES.filter((mode) => mode.cutoff > 0 && Math.abs(v - mode.cutoff) <= LP_CUTOFF_TOLERANCE) : [];
  const spatialCount = complete ? modes.reduce((count, mode) => count + (mode.l === 0 ? 1 : 2), 0) : null;
  return { v, complete, modes, atCutoff, spatialCount };
}

function lpModeLabel(mode) {
  return `LP<sub>${mode.l},${mode.m}</sub>`;
}

function updateVNumber() {
  const result = calculateVNumber(numberValue("vnDiameter"), numberValue("vnNa"), numberValue("vnWavelength"));
  const table = document.querySelector("#vnModesTable");
  const rows = document.querySelector("#vnModeRows");
  const note = document.querySelector("#vnModeNote");
  rows.innerHTML = "";
  table.hidden = true;
  if (!result) {
    ["vnValue", "vnFamilyCount", "vnSpatialCount", "vnPolarizedCount"].forEach((id) => setText(id, null));
    setText("vnRegime", "Enter valid inputs");
    note.textContent = "Enter finite, positive values for core diameter, NA and vacuum wavelength.";
    return;
  }

  const { v, complete, modes, atCutoff, spatialCount } = result;
  setText("vnValue", fmt(v, 8));
  setText("vnRegime", v > LP_BESSEL_ZEROS[0][0] + LP_CUTOFF_TOLERANCE ? "Multimode" : "Single spatial mode");
  setText("vnFamilyCount", complete ? modes.length : null);
  setText("vnSpatialCount", spatialCount);
  setText("vnPolarizedCount", complete ? 2 * spatialCount : `≈ ${fmt(v * v / 2, 5)}`);
  if (!complete) {
    note.textContent = `V exceeds ${LP_MAX_V}. The complete LP mode list and discrete counts are available only for V ≤ ${LP_MAX_V}. The total shown is the large-V estimate V²/2, including both polarizations.`;
    return;
  }

  table.hidden = false;
  rows.innerHTML = modes.map((mode) => `<tr><td>${lpModeLabel(mode)}</td><td>${mode.cutoff === 0 ? "0 (no cutoff)" : mode.cutoff.toFixed(6)}</td><td>${mode.l === 0 ? 1 : 2}</td><td>${mode.l === 0 ? 2 : 4}</td></tr>`).join("");
  note.innerHTML = atCutoff.length
    ? `${atCutoff.map(lpModeLabel).join(", ")} at cutoff (within numerical tolerance); excluded from the guided-mode counts.`
    : `${modes.length} supported LP ${modes.length === 1 ? "family" : "families"}, ordered by cutoff. These are allowed modes; actual excitation depends on the launch conditions.`;
}

const GAIN_RECOVERY_MEDIA = {
  er_zblan: {
    lifetimeMs: 6.9,
    defaultPresetValue: "er972",
    defaultAreaValue: "er_clad_250",
    presets: [
      { value: "er965", label: "965 nm pump, σa = 0.60", wavelengthNm: 965, sigmaAbsE25: 0.6, sigmaEmE25: 0 },
      { value: "er972", label: "972 nm pump, σa = 1.75", wavelengthNm: 972, sigmaAbsE25: 1.75, sigmaEmE25: 0 },
      { value: "er976", label: "976 nm pump, σa = 2.10", wavelengthNm: 976, sigmaAbsE25: 2.1, sigmaEmE25: 0 },
    ],
    areaPresets: [
      { value: "er_clad_250", label: "250 um cladding", diameterUm: 250 },
    ],
  },
  yb_fiber: {
    lifetimeMs: 0.77,
    defaultPresetValue: "yb976",
    defaultAreaValue: "yb_clad_250",
    presets: [
      { value: "yb976", label: "976 nm pump, σa = σe = 25", wavelengthNm: 976, sigmaAbsE25: 25, sigmaEmE25: 25 },
    ],
    areaPresets: [
      { value: "yb_core_6_6", label: "6.6 um SM core pump", diameterUm: 6.6 },
      { value: "yb_clad_250", label: "250 um cladding", diameterUm: 250 },
      { value: "yb_clad_400", label: "400 um cladding", diameterUm: 400 },
    ],
  },
};

function timeToSeconds(value, unit) {
  if (unit === "fs") return value * 1e-15;
  if (unit === "ps") return value * 1e-12;
  if (unit === "ns") return value * 1e-9;
  if (unit === "us") return value * 1e-6;
  if (unit === "ms") return value * 1e-3;
  return value;
}

function bandwidthToHz(value, unit) {
  if (unit === "thz") return value * 1e12;
  if (unit === "ghz") return value * 1e9;
  if (unit === "mhz") return value * 1e6;
  if (unit === "khz") return value * 1e3;
  return value;
}

function lengthToM(value, unit) {
  if (unit === "mm") return value / 1000;
  if (unit === "cm") return value / 100;
  return value;
}

function wavelengthBandwidthToHz(centerNm, bandwidthNm) {
  const centerM = centerNm * 1e-9;
  const bandwidthM = bandwidthNm * 1e-9;
  return (SPEED_OF_LIGHT * bandwidthM) / (centerM * centerM);
}

function frequencyBandwidthToNm(centerNm, bandwidthHz) {
  const centerM = centerNm * 1e-9;
  return ((centerM * centerM * bandwidthHz) / SPEED_OF_LIGHT) * 1e9;
}

function formatBandwidthAuto(valueHz) {
  return formatScaled(valueHz, [
    { factor: 1e12, unit: "THz" },
    { factor: 1e9, unit: "GHz" },
    { factor: 1e6, unit: "MHz" },
    { factor: 1e3, unit: "kHz" },
    { factor: 1, unit: "Hz" },
  ]);
}

function setPulseBandwidthMode(mode) {
  document.querySelectorAll("[data-pb-mode]").forEach((panel) => {
    panel.hidden = panel.dataset.pbMode !== mode;
  });
}

function setPulseBandwidthKind(kind) {
  document.querySelectorAll("[data-pb-bandwidth-kind]").forEach((panel) => {
    panel.hidden = panel.dataset.pbBandwidthKind !== kind;
  });
}

function setCavityMode(mode) {
  document.querySelectorAll("[data-cav-mode]").forEach((panel) => {
    panel.hidden = panel.dataset.cavMode !== mode;
  });
}

function updatePulseBandwidth() {
  const mode = document.querySelector("#pbMode")?.value || "duration-to-bandwidth";
  const kind = document.querySelector("#pbBandwidthKind")?.value || "wavelength";
  const tbp = Number(document.querySelector("#pbShape")?.value || 0.441);
  const centerNm = numberValue("pbCenter");

  setPulseBandwidthMode(mode);
  setPulseBandwidthKind(kind);

  if (centerNm <= 0 || tbp <= 0) {
    ["pbDurationResult", "pbFreqResult", "pbWaveResult", "pbTbpResult"].forEach((id) => setText(id, null));
    return;
  }

  let durationS;
  let bandwidthHz;

  if (mode === "duration-to-bandwidth") {
    durationS = timeToSeconds(numberValue("pbDuration"), document.querySelector("#pbDurationUnit")?.value || "fs");
    if (durationS <= 0) {
      ["pbDurationResult", "pbFreqResult", "pbWaveResult", "pbTbpResult"].forEach((id) => setText(id, null));
      return;
    }
    bandwidthHz = tbp / durationS;
  } else {
    if (kind === "frequency") {
      bandwidthHz = bandwidthToHz(numberValue("pbBandwidthFreq"), document.querySelector("#pbBandwidthFreqUnit")?.value || "thz");
    } else {
      bandwidthHz = wavelengthBandwidthToHz(centerNm, numberValue("pbBandwidthNm"));
    }
    if (bandwidthHz <= 0) {
      ["pbDurationResult", "pbFreqResult", "pbWaveResult", "pbTbpResult"].forEach((id) => setText(id, null));
      return;
    }
    durationS = tbp / bandwidthHz;
  }

  setText("pbDurationResult", formatTimeAuto(durationS));
  setText("pbFreqResult", formatBandwidthAuto(bandwidthHz));
  setText("pbWaveResult", fmt(frequencyBandwidthToNm(centerNm, bandwidthHz), 5), " nm");
  setText("pbTbpResult", fmt(tbp, 4));
}

function updateCavity() {
  const mode = document.querySelector("#cavMode")?.value || "length-to-rate";
  const type = document.querySelector("#cavType")?.value || "linear";
  const index = numberValue("cavIndex");
  const roundTripFactor = type === "linear" ? 2 : 1;
  let lengthM;
  let repRateHz;

  setCavityMode(mode);

  if (index <= 0) {
    ["cavRateResult", "cavLengthResult", "cavRoundTripResult", "cavRoundTripTime"].forEach((id) => setText(id, null));
    return;
  }

  if (mode === "rate-to-length") {
    repRateHz = rateToHz(numberValue("cavRate"), document.querySelector("#cavRateUnit")?.value || "mhz");
    if (repRateHz <= 0) {
      ["cavRateResult", "cavLengthResult", "cavRoundTripResult", "cavRoundTripTime"].forEach((id) => setText(id, null));
      return;
    }
    lengthM = SPEED_OF_LIGHT / (index * repRateHz * roundTripFactor);
  } else {
    lengthM = lengthToM(numberValue("cavLength"), document.querySelector("#cavLengthUnit")?.value || "m");
    if (lengthM <= 0) {
      ["cavRateResult", "cavLengthResult", "cavRoundTripResult", "cavRoundTripTime"].forEach((id) => setText(id, null));
      return;
    }
    repRateHz = SPEED_OF_LIGHT / (index * lengthM * roundTripFactor);
  }

  const roundTripLengthM = lengthM * roundTripFactor;
  setText("cavRateResult", formatRateAuto(repRateHz));
  setText("cavLengthResult", formatLengthAuto(lengthM));
  setText("cavRoundTripResult", formatLengthAuto(roundTripLengthM));
  setText("cavRoundTripTime", formatTimeAuto(1 / repRateHz));
}

function energyToJ(value, unit) {
  if (unit === "j") return value;
  if (unit === "mj") return value / 1000;
  if (unit === "uj") return value / 1000000;
  if (unit === "nj") return value / 1000000000;
  return value / 1000000000000;
}

function rateToHz(value, unit) {
  if (unit === "ghz") return value * 1000000000;
  if (unit === "mhz") return value * 1000000;
  if (unit === "khz") return value * 1000;
  return value;
}

function formatScaled(value, scales) {
  if (!Number.isFinite(value)) return "--";
  const abs = Math.abs(value);
  const scale = scales.find((candidate) => abs >= candidate.factor) || scales[scales.length - 1];
  return `${fmt(value / scale.factor, 5)} ${scale.unit}`;
}

function formatPowerAuto(valueW) {
  return formatScaled(valueW, [
    { factor: 1, unit: "W" },
    { factor: 1e-3, unit: "mW" },
    { factor: 1e-6, unit: "uW" },
    { factor: 1e-9, unit: "nW" },
  ]);
}

function formatEnergyAuto(valueJ) {
  return formatScaled(valueJ, [
    { factor: 1, unit: "J" },
    { factor: 1e-3, unit: "mJ" },
    { factor: 1e-6, unit: "uJ" },
    { factor: 1e-9, unit: "nJ" },
    { factor: 1e-12, unit: "pJ" },
  ]);
}

function formatRateAuto(valueHz) {
  return formatScaled(valueHz, [
    { factor: 1e9, unit: "GHz" },
    { factor: 1e6, unit: "MHz" },
    { factor: 1e3, unit: "kHz" },
    { factor: 1, unit: "Hz" },
  ]);
}

function formatTimeAuto(valueS) {
  return formatScaled(valueS, [
    { factor: 1, unit: "s" },
    { factor: 1e-3, unit: "ms" },
    { factor: 1e-6, unit: "us" },
    { factor: 1e-9, unit: "ns" },
    { factor: 1e-12, unit: "ps" },
    { factor: 1e-15, unit: "fs" },
  ]);
}

function setEnergyPowerMode(mode) {
  document.querySelectorAll("[data-energy-mode]").forEach((panel) => {
    panel.hidden = panel.dataset.energyMode !== mode;
  });
}

function updateEnergyPower() {
  const mode = document.querySelector("#epMode")?.value || "power-to-energy";
  const rateHz = rateToHz(numberValue("epRateInput"), document.querySelector("#epRateUnit")?.value || "khz");
  setEnergyPowerMode(mode);

  if (rateHz <= 0) {
    ["epPowerResult", "epEnergyResult", "epRateResult", "epPeriodResult"].forEach((id) => setText(id, null));
    return;
  }

  let energyJ;
  let powerW;

  if (mode === "power-to-energy") {
    powerW = powerToW(numberValue("epPowerInput"), document.querySelector("#epPowerUnit")?.value || "w");
    if (powerW <= 0) {
      ["epPowerResult", "epEnergyResult", "epRateResult", "epPeriodResult"].forEach((id) => setText(id, null));
      return;
    }
    energyJ = powerW / rateHz;
  } else {
    energyJ = energyToJ(numberValue("epEnergyInput"), document.querySelector("#epEnergyUnit")?.value || "uj");
    if (energyJ <= 0) {
      ["epPowerResult", "epEnergyResult", "epRateResult", "epPeriodResult"].forEach((id) => setText(id, null));
      return;
    }
    powerW = energyJ * rateHz;
  }

  setText("epPowerResult", formatPowerAuto(powerW));
  setText("epEnergyResult", formatEnergyAuto(energyJ));
  setText("epRateResult", formatRateAuto(rateHz));
  setText("epPeriodResult", formatTimeAuto(1 / rateHz));
}

function formatLengthAuto(valueM) {
  return formatScaled(valueM, [
    { factor: 1000, unit: "km" },
    { factor: 1, unit: "m" },
    { factor: 1e-3, unit: "mm" },
    { factor: 1e-6, unit: "um" },
    { factor: 1e-9, unit: "nm" },
  ]);
}

function updateRayleigh() {
  const diameterMm = numberValue("rayDiameter");
  const wavelengthM = numberValue("rayWavelength") * 1e-9;
  const m2 = numberValue("rayM2");

  if (diameterMm <= 0 || wavelengthM <= 0 || m2 <= 0) {
    ["rayLength", "rayConfocal"].forEach((id) => setText(id, null));
    return;
  }

  const radiusM = (diameterMm * 1e-3) / 2;
  const rayleighM = (Math.PI * radiusM * radiusM) / (m2 * wavelengthM);
  const diameterAtRayleighMm = diameterMm * Math.sqrt(2);

  setText("rayLength", formatLengthAuto(rayleighM));
  setText("rayConfocal", fmt(diameterAtRayleighMm, 5), " mm");
}

function estimatedEndcapRipplePercent(fiberDiameterUm, beamDiameterUm) {
  if (fiberDiameterUm <= 0 || beamDiameterUm <= 0) return NaN;
  const apertureToBeamRatio = fiberDiameterUm / beamDiameterUm;
  return 200 * Math.exp(-(apertureToBeamRatio * apertureToBeamRatio));
}

function fusedSilicaIndex(wavelengthUm) {
  const lambda2 = wavelengthUm * wavelengthUm;
  const n2 = 1
    + (0.6961663 * lambda2) / (lambda2 - 0.0684043 ** 2)
    + (0.4079426 * lambda2) / (lambda2 - 0.1162414 ** 2)
    + (0.8974794 * lambda2) / (lambda2 - 9.896161 ** 2);
  return Math.sqrt(n2);
}

function endcapLengthForDiameter(rayleighM, fiberMfdUm, targetDiameterUm) {
  const targetRatio = targetDiameterUm / fiberMfdUm;
  return targetRatio <= 1 ? 0 : rayleighM * Math.sqrt((targetRatio * targetRatio) - 1);
}

function updateEndcap() {
  const wavelengthNm = numberValue("endWavelength");
  const wavelengthM = wavelengthNm * 1e-9;
  const wavelengthUm = wavelengthNm / 1000;
  const index = fusedSilicaIndex(wavelengthUm);
  const fiberMfdUm = numberValue("endInitialDiameter");
  const fiberDiameterUm = numberValue("endFiberDiameter");
  const outputIds = [
    "endLength",
    "endSafeDiameter",
    "endTargetRipple",
    "endApertureCheck",
  ];

  if (
    wavelengthM <= 0 ||
    !Number.isFinite(index) ||
    fiberMfdUm <= 0 ||
    fiberDiameterUm <= 0
  ) {
    outputIds.forEach((id) => setText(id, null));
    return;
  }

  const pulseEnergyJ = numberValue("endPulseEnergy") * 1e-3;
  const effectiveDurationNs = numberValue("endPulseDuration");
  const referenceDurationNs = 1;
  const referenceThresholdJPerCm2 = numberValue("endPulseThreshold");
  const safetyFactor = numberValue("endPulseSafetyFactor");
  if (pulseEnergyJ < 0 || effectiveDurationNs <= 0 || referenceThresholdJPerCm2 <= 0 || safetyFactor < 1) {
    outputIds.forEach((id) => setText(id, null));
    return;
  }
  const burstThresholdJPerCm2 = referenceThresholdJPerCm2 * Math.sqrt(effectiveDurationNs / referenceDurationNs);
  const allowedFluenceJPerCm2 = burstThresholdJPerCm2 / safetyFactor;
  const allowedFluenceJPerM2 = allowedFluenceJPerCm2 * 1e4;
  const safeRadiusM = Math.sqrt((2 * pulseEnergyJ) / (Math.PI * allowedFluenceJPerM2));
  const safeDiameterUm = safeRadiusM * 2 * 1e6;

  if (!Number.isFinite(safeDiameterUm) || safeDiameterUm < 0) {
    outputIds.forEach((id) => setText(id, null));
    return;
  }

  const outputDiameterUm = safeDiameterUm;
  const waistRadiusM = (fiberMfdUm * 1e-6) / 2;
  const rayleighM = (Math.PI * index * waistRadiusM * waistRadiusM) / wavelengthM;
  const requiredLengthM = endcapLengthForDiameter(rayleighM, fiberMfdUm, outputDiameterUm);
  const apertureToOutputRatio = fiberDiameterUm / outputDiameterUm;
  const outputRipplePercent = estimatedEndcapRipplePercent(fiberDiameterUm, outputDiameterUm);

  let apertureCheck = safeDiameterUm <= fiberMfdUm ? "Already below threshold at fiber MFD" : "Low clipping ripple";
  if (apertureToOutputRatio < 1) {
    apertureCheck = "Required beam is larger than the aperture";
  } else if (apertureToOutputRatio < 1.6) {
    apertureCheck = "High clipping ripple expected";
  } else if (apertureToOutputRatio < 2.29) {
    apertureCheck = "Moderate clipping ripple expected";
  }

  setText("endLength", fmt(requiredLengthM * 1000, 5), " mm");
  setText("endSafeDiameter", fmt(outputDiameterUm, 5), " um");
  setText("endTargetRipple", `±${fmt(outputRipplePercent, 4)}`, " %");
  setText("endApertureCheck", apertureCheck);
}


function updateFeedback() {
  const nFiber = numberValue("fbIndex");
  const naClad = numberValue("fbNa");

  if (nFiber <= 0 || naClad <= 0) {
    setText("fbAlphaMin", null);
    return;
  }

  const acceptanceRatio = naClad / nFiber;
  if (acceptanceRatio > 1) {
    setText("fbAlphaMin", "no solution");
    return;
  }

  const thetaMax = radToDeg(Math.asin(acceptanceRatio));
  const alphaMin = thetaMax / 2;
  setText("fbAlphaMin", fmt(alphaMin, 5), " deg");
}

function anglePoint(origin, length, angleDeg) {
  const rad = degToRad(angleDeg);
  return {
    x: origin.x + length * Math.cos(rad),
    y: origin.y - length * Math.sin(rad),
  };
}

function oppositeAnglePoint(origin, length, angleDeg) {
  const rad = degToRad(angleDeg);
  return {
    x: origin.x - length * Math.cos(rad),
    y: origin.y + length * Math.sin(rad),
  };
}

function arcPoints(origin, radius, startDeg, endDeg, steps = 24) {
  const points = [];
  for (let index = 0; index <= steps; index += 1) {
    const t = index / steps;
    const angle = startDeg + (endDeg - startDeg) * t;
    const point = anglePoint(origin, radius, angle);
    points.push(`${fmt(point.x, 6)},${fmt(point.y, 6)}`);
  }
  return points.join(" ");
}

const ANGLED_CLEAVE_INDEX = 1.45;
const HFV002_LENGTH_MM = 82.5;
const HFV002_SCALE_PX_PER_MM = 5;

function renderAngledCleaveSvg(id, direction, thetaFiber, thetaAir, thetaTilt) {
  const svg = document.querySelector(`#${id}`);
  if (!svg) return;

  const directionSign = direction === "up" ? 1 : -1;
  const origin = { x: 70, y: 170 };
  const holderEndX = origin.x + HFV002_LENGTH_MM * HFV002_SCALE_PX_PER_MM;
  const fiberAngle = directionSign * thetaTilt;
  const fiberEnd = anglePoint(origin, HFV002_LENGTH_MM * HFV002_SCALE_PX_PER_MM, fiberAngle);
  const referenceFaceAngle = fiberAngle + 90;
  const polishedFaceAngle = referenceFaceAngle + directionSign * thetaFiber;
  const bodyHalf = 13;
  const shadowHalf = 16;
  const fiberRad = degToRad(fiberAngle);
  const axisUnit = { x: Math.cos(fiberRad), y: -Math.sin(fiberRad) };
  const normalUnit = { x: -axisUnit.y, y: axisUnit.x };
  const shiftPoint = (point, unit, amount) => ({
    x: point.x + unit.x * amount,
    y: point.y + unit.y * amount,
  });
  const projectOnNormal = (point) => (point.x - origin.x) * normalUnit.x + (point.y - origin.y) * normalUnit.y;
  const pointsAttr = (points) => points.map((point) => `${fmt(point.x, 6)},${fmt(point.y, 6)}`).join(" ");
  const faceBodyA = anglePoint(origin, bodyHalf, polishedFaceAngle);
  const faceBodyB = oppositeAnglePoint(origin, bodyHalf, polishedFaceAngle);
  const [bodyStartTop, bodyStartBottom] =
    projectOnNormal(faceBodyA) < projectOnNormal(faceBodyB)
      ? [faceBodyA, faceBodyB]
      : [faceBodyB, faceBodyA];
  const bodyEndTop = shiftPoint(fiberEnd, normalUnit, -bodyHalf);
  const bodyEndBottom = shiftPoint(fiberEnd, normalUnit, bodyHalf);
  const bodyPoints = pointsAttr([bodyStartTop, bodyEndTop, bodyEndBottom, bodyStartBottom]);
  const faceShadowA = anglePoint(origin, shadowHalf, polishedFaceAngle);
  const faceShadowB = oppositeAnglePoint(origin, shadowHalf, polishedFaceAngle);
  const [shadowStartTop, shadowStartBottom] =
    projectOnNormal(faceShadowA) < projectOnNormal(faceShadowB)
      ? [faceShadowA, faceShadowB]
      : [faceShadowB, faceShadowA];
  const shadowEndTop = shiftPoint(fiberEnd, normalUnit, -shadowHalf);
  const shadowEndBottom = shiftPoint(fiberEnd, normalUnit, shadowHalf);
  const shadowPoints = pointsAttr([shadowStartTop, shadowEndTop, shadowEndBottom, shadowStartBottom]);
  const referenceFaceA = shiftPoint(origin, normalUnit, -(bodyHalf + 8));
  const referenceFaceB = shiftPoint(origin, normalUnit, bodyHalf + 8);
  const facetA = bodyStartTop;
  const facetB = bodyStartBottom;
  const offsetMm = HFV002_LENGTH_MM * Math.tan(degToRad(thetaTilt));
  const offsetLabel = `${fmt(offsetMm, 5)} mm`;
  const statusText = Math.abs(thetaTilt) < 0.001 ? "Fiber aligned to fixed mount axis" : `Mount fixed; fiber rotates ${direction}`;
  const gridDots = [];

  for (let x = 24; x <= 590; x += 28) {
    for (let y = 40; y <= 300; y += 28) {
      gridDots.push(`<circle class="ac-grid-dot" cx="${x}" cy="${y}" r="1.45"></circle>`);
    }
  }

  svg.innerHTML = `
    <defs>
      <marker id="${id}-arrow-dark" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M 0 0 L 10 5 L 0 10 Z" fill="#30363d"></path>
      </marker>
    </defs>
    <rect class="ac-stage" x="0" y="0" width="620" height="340" rx="12"></rect>
    <g aria-hidden="true">${gridDots.join("")}</g>

    <polygon class="ac-mount-body" points="
      ${origin.x},${origin.y - 25}
      ${origin.x + 50},${origin.y - 25}
      ${origin.x + 257},${origin.y - 90}
      ${holderEndX},${origin.y - 90}
      ${holderEndX},${origin.y + 90}
      ${origin.x + 257},${origin.y + 90}
      ${origin.x + 50},${origin.y + 25}
      ${origin.x},${origin.y + 25}
    "></polygon>
    <polygon class="ac-mount-top" points="
      ${origin.x + 8},${origin.y - 14}
      ${origin.x + 58},${origin.y - 14}
      ${origin.x + 265},${origin.y - 70}
      ${holderEndX - 10},${origin.y - 70}
      ${holderEndX - 10},${origin.y + 70}
      ${origin.x + 265},${origin.y + 70}
      ${origin.x + 58},${origin.y + 14}
      ${origin.x + 8},${origin.y + 14}
    "></polygon>
    <line class="ac-groove" x1="${origin.x}" y1="${origin.y}" x2="${holderEndX}" y2="${origin.y}"></line>
    <line class="ac-reference-line" x1="${origin.x}" y1="${origin.y}" x2="${holderEndX + 28}" y2="${origin.y}"></line>
    <g>
      <rect class="ac-clamp" x="${origin.x + 292}" y="${origin.y - 18}" width="36" height="36" rx="8"></rect>
      <circle class="ac-clamp-hole" cx="${origin.x + 310}" cy="${origin.y}" r="8"></circle>
      <rect class="ac-clamp" x="${origin.x + 362}" y="${origin.y - 18}" width="36" height="36" rx="8"></rect>
      <circle class="ac-clamp-hole" cx="${origin.x + 380}" cy="${origin.y}" r="8"></circle>
    </g>

    <line class="ac-incident-beam" x1="18" y1="${origin.y}" x2="${origin.x - 10}" y2="${origin.y}"></line>
    <text class="ac-label" x="24" y="${origin.y - 18}">incident beam</text>

    <polygon class="ac-fiber-shadow" points="${shadowPoints}"></polygon>
    <polygon class="ac-fiber-body" points="${bodyPoints}"></polygon>
    <line class="ac-fiber-core" x1="${origin.x}" y1="${origin.y}" x2="${fiberEnd.x}" y2="${fiberEnd.y}"></line>
    <line class="ac-endface-reference" x1="${referenceFaceA.x}" y1="${referenceFaceA.y}" x2="${referenceFaceB.x}" y2="${referenceFaceB.y}"></line>
    <line class="ac-facet" x1="${facetA.x}" y1="${facetA.y}" x2="${facetB.x}" y2="${facetB.y}"></line>
    <circle class="ac-pivot" cx="${origin.x}" cy="${origin.y}" r="5"></circle>

    <line class="ac-dimension-line" x1="${fiberEnd.x}" y1="${origin.y}" x2="${fiberEnd.x}" y2="${fiberEnd.y}"></line>
    <line class="ac-dimension-tick" x1="${fiberEnd.x - 10}" y1="${origin.y}" x2="${fiberEnd.x + 10}" y2="${origin.y}"></line>
    <line class="ac-dimension-tick" x1="${fiberEnd.x - 10}" y1="${fiberEnd.y}" x2="${fiberEnd.x + 10}" y2="${fiberEnd.y}"></line>
    <text class="ac-dimension-text" x="${fiberEnd.x + 14}" y="${(origin.y + fiberEnd.y) / 2 + 4}">${offsetLabel}</text>

    <polyline class="ac-arc-polish" points="${arcPoints(origin, 40, referenceFaceAngle, polishedFaceAngle)}"></polyline>
    <text class="ac-label" x="${fiberEnd.x - 138}" y="${fiberEnd.y + (direction === "up" ? -16 : 26)}">rotating fiber on mount</text>
    <text class="ac-label" x="${origin.x + 36}" y="${origin.y + (direction === "up" ? -54 : 68)}">polish angle &theta;<tspan baseline-shift="sub" font-size="0.72em">fiber</tspan> = ${fmt(thetaFiber, 5)} deg</text>
    <text class="ac-muted" x="${origin.x + 20}" y="${origin.y + (direction === "up" ? 48 : -40)}">dashed: 0 deg end face</text>
    <text class="ac-label" x="24" y="30">HFV002-style mount fixed, 82.5 mm long</text>
    <text class="ac-muted" x="24" y="54">${statusText}; n = ${ANGLED_CLEAVE_INDEX}</text>
    <g class="ac-legend" transform="translate(24 304)">
      <circle class="ac-legend-incident" cx="0" cy="0" r="5"></circle>
      <text x="12" y="5">incident beam</text>
      <circle class="ac-legend-axis" cx="122" cy="0" r="5"></circle>
      <text x="134" y="5">fiber on mount</text>
      <circle class="ac-legend-facet" cx="244" cy="0" r="5"></circle>
      <text x="256" y="5">polished end face</text>
    </g>
  `;
}

function renderAngledDerivationSvg(id, direction, thetaFiber, thetaAir, thetaTilt) {
  const svg = document.querySelector(`#${id}`);
  if (!svg) return;

  const directionSign = direction === "up" ? 1 : -1;
  const origin = { x: 175, y: 172 };
  const fiberAngle = directionSign * thetaTilt;
  const normalAngle = directionSign * thetaAir;
  const referenceFaceAngle = fiberAngle + 90;
  const polishedFaceAngle = referenceFaceAngle + directionSign * thetaFiber;
  const fiberLength = 330;
  const bodyHalf = 26;
  const fiberEnd = anglePoint(origin, fiberLength, fiberAngle);
  const rayEnd = anglePoint(origin, fiberLength + 40, fiberAngle);
  const normalEnd = anglePoint(origin, 170, normalAngle);
  const normalBack = oppositeAnglePoint(origin, 95, normalAngle);
  const fiberRad = degToRad(fiberAngle);
  const axisUnit = { x: Math.cos(fiberRad), y: -Math.sin(fiberRad) };
  const normalUnit = { x: -axisUnit.y, y: axisUnit.x };
  const shiftPoint = (point, unit, amount) => ({
    x: point.x + unit.x * amount,
    y: point.y + unit.y * amount,
  });
  const projectOnNormal = (point) => (point.x - origin.x) * normalUnit.x + (point.y - origin.y) * normalUnit.y;
  const pointsAttr = (points) => points.map((point) => `${fmt(point.x, 6)},${fmt(point.y, 6)}`).join(" ");
  const faceA = anglePoint(origin, bodyHalf, polishedFaceAngle);
  const faceB = oppositeAnglePoint(origin, bodyHalf, polishedFaceAngle);
  const [startTop, startBottom] =
    projectOnNormal(faceA) < projectOnNormal(faceB) ? [faceA, faceB] : [faceB, faceA];
  const fiberBodyPoints = pointsAttr([
    startTop,
    shiftPoint(fiberEnd, normalUnit, -bodyHalf),
    shiftPoint(fiberEnd, normalUnit, bodyHalf),
    startBottom,
  ]);
  const labelY = direction === "up" ? -1 : 1;
  const airArcStart = 180;
  const airArcEnd = 180 + normalAngle;
  const thetaAirLabel = anglePoint(origin, 58, 180 + normalAngle / 2);
  const thetaTiltLabel = anglePoint(origin, 142, fiberAngle / 2);
  const thetaFiberLabel = anglePoint(origin, 86, (normalAngle + fiberAngle) / 2);

  svg.innerHTML = `
    <defs>
      <marker id="${id}-red-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
        <path d="M 0 0 L 10 5 L 0 10 Z" fill="#e00012"></path>
      </marker>
    </defs>
    <rect class="ad-bg" x="0" y="0" width="660" height="340" rx="10"></rect>
    <ellipse class="ad-lens" cx="72" cy="${origin.y}" rx="10" ry="44"></ellipse>
    <text class="ad-label" x="32" y="${origin.y + 70}">Collimating lens</text>

    <line class="ad-baseline" x1="30" y1="${origin.y}" x2="625" y2="${origin.y}"></line>
    <line class="ad-incident" x1="30" y1="${origin.y}" x2="${origin.x}" y2="${origin.y}"></line>

    <polygon class="ad-fiber" points="${fiberBodyPoints}"></polygon>
    <line class="ad-fiber-edge" x1="${startTop.x}" y1="${startTop.y}" x2="${startBottom.x}" y2="${startBottom.y}"></line>
    <line class="ad-ray" x1="${origin.x}" y1="${origin.y}" x2="${rayEnd.x}" y2="${rayEnd.y}" marker-end="url(#${id}-red-arrow)"></line>
    <line class="ad-normal" x1="${normalBack.x}" y1="${normalBack.y}" x2="${normalEnd.x}" y2="${normalEnd.y}"></line>

    <polyline class="ad-arc-air" points="${arcPoints(origin, 46, airArcStart, airArcEnd)}"></polyline>
    <polyline class="ad-arc-fiber" points="${arcPoints(origin, 74, fiberAngle, normalAngle)}"></polyline>
    <polyline class="ad-arc-tilt" points="${arcPoints(origin, 128, 0, fiberAngle)}"></polyline>

    <text class="ad-label ad-title" x="24" y="36">Schematic</text>
    <text class="ad-label" x="360" y="40">Normal of the angled fiber tip</text>
    <text class="ad-label" x="388" y="${origin.y + labelY * -54}">
      <tspan x="388" dy="0">Refracted beam follows</tspan>
      <tspan x="388" dy="18">the fiber axis</tspan>
    </text>
    <text class="ad-label" x="${thetaAirLabel.x - 18}" y="${thetaAirLabel.y + (direction === "up" ? 18 : -10)}">&theta;<tspan baseline-shift="sub" font-size="0.72em">air</tspan></text>
    <text class="ad-label" x="${thetaFiberLabel.x + 6}" y="${thetaFiberLabel.y + (direction === "up" ? -8 : 18)}">&theta;<tspan baseline-shift="sub" font-size="0.72em">fiber</tspan></text>
    <text class="ad-label" x="${thetaTiltLabel.x + 8}" y="${thetaTiltLabel.y + (direction === "up" ? -8 : 18)}">&theta;<tspan baseline-shift="sub" font-size="0.72em">tilt</tspan></text>
  `;
}

function updateAngledCleave() {
  const thetaFiber = numberValue("acThetaFiber");
  const direction = document.querySelector("#acDirection")?.value || "up";

  if (thetaFiber < 0) {
    setText("acThetaTilt", null);
    setText("acEndOffset", null);
    ["acDerivThetaFiber", "acDerivThetaAir", "acDerivThetaAirCopy", "acDerivThetaFiberCopy", "acDerivThetaTilt"].forEach((id) =>
      setText(id, null),
    );
    return;
  }

  const sinAir = ANGLED_CLEAVE_INDEX * Math.sin(degToRad(thetaFiber));
  if (sinAir > 1) {
    setText("acThetaTilt", "no solution");
    setText("acEndOffset", "no solution");
    ["acDerivThetaFiber", "acDerivThetaAir", "acDerivThetaAirCopy", "acDerivThetaFiberCopy", "acDerivThetaTilt"].forEach((id) =>
      setText(id, "no solution"),
    );
    return;
  }

  const thetaAir = radToDeg(Math.asin(sinAir));
  const thetaTilt = Math.abs(thetaAir - thetaFiber);
  const signedPrefix = direction === "up" ? "+" : "-";
  const endOffset = HFV002_LENGTH_MM * Math.tan(degToRad(thetaTilt));

  setText("acThetaTilt", `${signedPrefix}${fmt(thetaTilt, 5)}`, " deg");
  setText("acEndOffset", fmt(endOffset, 5), " mm");
  renderAngledCleaveSvg("acSvg", direction, thetaFiber, thetaAir, thetaTilt);
  renderAngledDerivationSvg("acDerivationSvg", direction, thetaFiber, thetaAir, thetaTilt);
  setText("acDerivIndex", fmt(ANGLED_CLEAVE_INDEX, 4));
  setText("acDerivThetaFiber", fmt(thetaFiber, 5), " deg");
  setText("acDerivThetaAir", fmt(thetaAir, 5), " deg");
  setText("acDerivThetaAirCopy", fmt(thetaAir, 5), " deg");
  setText("acDerivThetaFiberCopy", fmt(thetaFiber, 5), " deg");
  setText("acDerivThetaTilt", fmt(thetaTilt, 5), " deg");
}

function setCollimationMethod(method) {
  document.querySelectorAll("[data-col-method]").forEach((panel) => {
    panel.hidden = panel.dataset.colMethod !== method;
  });
  document.querySelectorAll("[data-col-formula]").forEach((panel) => {
    panel.hidden = panel.dataset.colFormula !== method;
  });
}

function updateCollimation() {
  const method = document.querySelector("#colMethod")?.value || "mfd";
  const clearAperture = numberValue("colClearAperture");
  const outputIds = ["colDiameter", "colDivergence", "colRayleigh", "colLensFill"];
  setCollimationMethod(method);

  let diameter;
  let divergenceMrad;
  let wavelengthNm;
  let focalMm;

  if (clearAperture <= 0) {
    outputIds.forEach((id) => setText(id, null));
    return;
  }

  if (method === "na") {
    wavelengthNm = numberValue("colWavelengthNa");
    const na = numberValue("colNaInput");
    const coreUm = numberValue("colCore");
    const fMm = numberValue("colFocalNa");
    if (wavelengthNm <= 0 || na <= 0 || coreUm <= 0 || fMm <= 0) {
      outputIds.forEach((id) => setText(id, null));
      return;
    }

    focalMm = fMm;
    diameter = 2 * fMm * na;
    divergenceMrad = coreUm / fMm;
  } else {
    wavelengthNm = numberValue("colWavelength");
    const wavelengthUm = wavelengthNm / 1000;
    const mfdUm = numberValue("colMfd");
    const fMm = numberValue("colFocalMfd");
    if (wavelengthNm <= 0 || wavelengthUm <= 0 || mfdUm <= 0 || fMm <= 0) {
      outputIds.forEach((id) => setText(id, null));
      return;
    }

    focalMm = fMm;
    diameter = (4 * wavelengthUm * fMm) / (Math.PI * mfdUm);
    divergenceMrad = mfdUm / fMm;
  }

  const wavelengthMm = wavelengthNm * 1e-6;
  const collimatedRadiusMm = diameter / 2;
  const rayleighLengthM = (Math.PI * collimatedRadiusMm * collimatedRadiusMm) / wavelengthMm / 1000;
  const analysis = fNumberAnalysis(focalMm, diameter, clearAperture);

  setText("colDiameter", fmt(diameter, 4), " mm");
  setText("colDivergence", fmt(divergenceMrad, 4), " mrad");
  setText("colRayleigh", fmt(rayleighLengthM, 4), " m");
  setText("colLensFill", analysis ? fmt(analysis.fill, 5) : null, analysis ? " %" : "");
}

function setSvgText(id, value) {
  const element = document.querySelector(`#${id}`);
  if (element) element.textContent = value;
}

function setSvgAttr(id, attrs) {
  const element = document.querySelector(`#${id}`);
  if (!element) return;
  Object.entries(attrs).forEach(([key, value]) => element.setAttribute(key, value));
}

function setSvgVisible(id, visible) {
  const element = document.querySelector(`#${id}`);
  if (element) element.style.display = visible ? "" : "none";
}

function positiveLensPath(x, top = 142, bottom = 498, bow = 28) {
  const mid = (top + bottom) / 2;
  return `M ${x} ${top} Q ${x + bow} ${mid} ${x} ${bottom} Q ${x - bow} ${mid} ${x} ${top}`;
}

function negativeLensPath(x, top = 172, bottom = 468, bow = 22, width = 52) {
  const mid = (top + bottom) / 2;
  return `M ${x - width / 2} ${top} Q ${x} ${mid} ${x - width / 2} ${bottom} L ${x + width / 2} ${bottom} Q ${x} ${mid} ${x + width / 2} ${top} Z`;
}

function idealTelescopeSpacing(type, f1, f2) {
  return type === "keplerian" ? f1 + f2 : f2 - f1;
}

function configureTelescopeSpacingSlider(type, f1, f2, idealLength) {
  const slider = document.querySelector("#telSpacing");
  const value = document.querySelector("#telSpacingValue");
  const reset = document.querySelector("#telSpacingReset");
  const valid = Number.isFinite(idealLength) && idealLength > 0;
  if (!slider || !value) return valid ? idealLength : NaN;

  const signature = `${type}:${f1}:${f2}`;
  if (state.telescopeSignature !== signature) {
    state.telescopeSignature = signature;
    state.telescopeSpacingMode = "auto";
  }

  const min = valid
    ? Math.max(1, Math.round(type === "keplerian" ? f1 * 0.6 : idealLength * 0.35))
    : 1;
  const max = valid
    ? Math.max(min + 1, Math.round(idealLength + f2 * 0.8))
    : 2;
  slider.min = String(min);
  slider.max = String(max);
  slider.disabled = !valid;
  if (reset) reset.disabled = !valid;

  let spacing = Number(slider.value);
  if (!valid || state.telescopeSpacingMode === "auto" || !Number.isFinite(spacing)) {
    spacing = valid ? idealLength : min;
  }
  spacing = Math.min(Math.max(spacing, min), max);
  slider.value = String(Math.round(spacing));
  value.textContent = valid ? `${fmt(spacing, 5)} mm` : "--";
  return spacing;
}

function telescopeState(type, spacing, f1, f2, idealLength) {
  const tolerance = Math.max(0.5, Math.abs(idealLength) * 0.003);
  if (type === "keplerian") {
    if (Math.abs(spacing - idealLength) <= tolerance) {
      return { color: "#4ade80", message: "State: d = f1 + f2 (Collimated)" };
    }
    if (Math.abs(spacing - f1) <= tolerance) {
      return { color: "#ef4444", message: "State: d = f1 (Focus on L2)" };
    }
    if (spacing < f1) {
      return { color: "#fca5a5", message: "State: d < f1 (Converging)" };
    }
    if (spacing < idealLength) {
      return { color: "#fbbf24", message: "State: f1 < d < f1 + f2 (Diverging)" };
    }
    return { color: "#60a5fa", message: "State: d > f1 + f2 (Converging)" };
  }

  if (Math.abs(spacing - idealLength) <= tolerance) {
    return { color: "#4ade80", message: "State: d = f2 - |f1| (Collimated)" };
  }
  if (spacing < idealLength) {
    return { color: "#fbbf24", message: "State: d < f2 - |f1| (Diverging)" };
  }
  return { color: "#60a5fa", message: "State: d > f2 - |f1| (Converging)" };
}


const DEFAULT_LENS_APERTURE_MM = 25.4;

function fNumberAnalysis(focalMm, beamDiameterMm, clearApertureMm = DEFAULT_LENS_APERTURE_MM) {
  if (focalMm <= 0 || beamDiameterMm <= 0 || clearApertureMm <= 0) return null;

  const effectiveDiameter = Math.min(beamDiameterMm, clearApertureMm);
  const fNumber = focalMm / beamDiameterMm;
  const effectiveFNumber = focalMm / effectiveDiameter;
  const halfAngleRad = Math.atan(effectiveDiameter / (2 * focalMm));
  return {
    fNumber,
    effectiveFNumber,
    halfAngleDeg: radToDeg(halfAngleRad),
    airNa: Math.sin(halfAngleRad),
    fill: (beamDiameterMm / clearApertureMm) * 100,
  };
}

function fNumberWarning(analysis) {
  if (!analysis) return "--";

  const warnings = [];
  if (analysis.fill >= 100) {
    warnings.push("Beam clips the clear aperture.");
  } else if (analysis.fill >= 85) {
    warnings.push("Beam is close to the clear aperture.");
  }

  if (analysis.effectiveFNumber < 4) {
    warnings.push("If using a plano-convex lens: strong spherical aberration risk.");
  } else if (analysis.effectiveFNumber < 8) {
    warnings.push("If using a plano-convex lens: check spherical aberration.");
  } else {
    warnings.push("If using a plano-convex lens, spherical aberration is usually mild when beam fill is modest.");
  }

  return warnings.join(" ");
}

function telescopeLensWarning(l1Analysis, l2Analysis) {
  if (!l1Analysis || !l2Analysis) return "--";

  const maxFill = Math.max(l1Analysis.fill, l2Analysis.fill);
  const minFNumber = Math.min(l1Analysis.effectiveFNumber, l2Analysis.effectiveFNumber);
  const warnings = [];

  if (maxFill >= 100) {
    warnings.push("Beam overfills the 1 inch lens aperture.");
  } else if (maxFill >= 85) {
    warnings.push("Beam is close to the 1 inch clear aperture.");
  }

  if (minFNumber < 4) {
    warnings.push("Low f/#: simple singlet lenses can show strong spherical aberration.");
  } else if (minFNumber < 8) {
    warnings.push("Moderate f/#: check spherical aberration if using simple singlets.");
  } else if (warnings.length === 0) {
    warnings.push("Aperture fill and f/# look gentle for this telescope.");
  }

  return warnings.join(" ");
}

function updateFNumber() {
  const focal = numberValue("fnFocal");
  const beamDiameter = numberValue("fnBeamDiameter");
  const clearAperture = numberValue("fnClearAperture");
  const ids = ["fnNumber", "fnEffective", "fnHalfAngle", "fnFill", "fnWarning"];
  const analysis = fNumberAnalysis(focal, beamDiameter, clearAperture);

  if (!analysis) {
    ids.forEach((id) => setText(id, null));
    return;
  }

  setText("fnNumber", fmt(analysis.fNumber, 5));
  setText("fnEffective", fmt(analysis.effectiveFNumber, 5));
  setText("fnHalfAngle", fmt(analysis.halfAngleDeg, 5), " deg");
  setText("fnFill", fmt(analysis.fill, 5), " %");
  setText("fnWarning", fNumberWarning(analysis));
}

function updateTelescopeSvg(type, din, f1, f2, mag, idealLength, spacing) {
  const svg = document.querySelector("#telDynamicSvg");
  if (!svg) return;

  const centerY = 320;
  const xStart = 62;
  const xEnd = 838;
  const x1 = 205;
  const slider = document.querySelector("#telSpacing");
  const maxSpacing = slider ? Number(slider.max) : Math.max(idealLength, spacing, 1);
  const scale = Math.min(3, Math.max(1.2, (xEnd - 110 - x1) / Math.max(maxSpacing, 1)));
  const spacingPx = Math.max(1, spacing * scale);
  const x2 = x1 + spacingPx;
  const lensDiameterMm = 25.4;
  const lensHalfPx = 112;
  const mmToPx = (2 * lensHalfPx) / lensDiameterMm;
  const inputRadius = (din / 2) * mmToPx;
  const f1Px = Math.max(f1 * scale, 1);
  const f2Px = Math.max(f2 * scale, 1);

  let topPoints;
  let bottomPoints;
  let fillPoints;
  let topL2;
  let bottomL2;
  let topEnd;
  let bottomEnd;

  const topIn = centerY - inputRadius;
  const bottomIn = centerY + inputRadius;

  if (type === "keplerian") {
    const focusX = x1 + f1Px;
    const mTopMiddle = inputRadius / f1Px;
    const hTopL2 = -mTopMiddle * (x2 - focusX);
    topL2 = centerY + hTopL2;
    const mTopOut = mTopMiddle - (-hTopL2 / f2Px);
    topEnd = topL2 + mTopOut * (xEnd - x2);

    const mBottomMiddle = -inputRadius / f1Px;
    const hBottomL2 = -mBottomMiddle * (x2 - focusX);
    bottomL2 = centerY + hBottomL2;
    const mBottomOut = mBottomMiddle - (-hBottomL2 / f2Px);
    bottomEnd = bottomL2 + mBottomOut * (xEnd - x2);

    topPoints = `${xStart},${topIn} ${x1},${topIn} ${x2},${topL2} ${xEnd},${topEnd}`;
    bottomPoints = `${xStart},${bottomIn} ${x1},${bottomIn} ${x2},${bottomL2} ${xEnd},${bottomEnd}`;
    fillPoints = `${xStart},${topIn} ${x1},${topIn} ${x2},${topL2} ${xEnd},${topEnd} ${xEnd},${bottomEnd} ${x2},${bottomL2} ${x1},${bottomIn} ${xStart},${bottomIn}`;

    setSvgAttr("telFocusDot", { cx: focusX, cy: centerY, r: 4 });
    setSvgAttr("telFocusLabel", { x: focusX, y: centerY + 28 });
    setSvgText("telFocusLabel", "F1");
    ["telFocusDot", "telFocusLabel"].forEach((id) => setSvgVisible(id, true));
    ["telVirtualTop", "telVirtualBottom"].forEach((id) => setSvgVisible(id, false));
  } else {
    const virtualFocusX = x1 - f1Px;
    const mTopIn = -inputRadius / f1Px;
    const hTopL2 = mTopIn * (x2 - virtualFocusX);
    topL2 = centerY + hTopL2;
    const mTopOut = mTopIn - (hTopL2 / f2Px);
    topEnd = topL2 + mTopOut * (xEnd - x2);

    const mBottomIn = inputRadius / f1Px;
    const hBottomL2 = mBottomIn * (x2 - virtualFocusX);
    bottomL2 = centerY + hBottomL2;
    const mBottomOut = mBottomIn - (hBottomL2 / f2Px);
    bottomEnd = bottomL2 + mBottomOut * (xEnd - x2);

    topPoints = `${xStart},${topIn} ${x1},${topIn} ${x2},${topL2} ${xEnd},${topEnd}`;
    bottomPoints = `${xStart},${bottomIn} ${x1},${bottomIn} ${x2},${bottomL2} ${xEnd},${bottomEnd}`;
    fillPoints = `${xStart},${topIn} ${x1},${topIn} ${x2},${topL2} ${xEnd},${topEnd} ${xEnd},${bottomEnd} ${x2},${bottomL2} ${x1},${bottomIn} ${xStart},${bottomIn}`;

    setSvgAttr("telVirtualTop", { x1: virtualFocusX, y1: centerY, x2: x1, y2: topIn });
    setSvgAttr("telVirtualBottom", { x1: virtualFocusX, y1: centerY, x2: x1, y2: bottomIn });
    ["telVirtualTop", "telVirtualBottom"].forEach((id) => setSvgVisible(id, true));
    ["telFocusDot", "telFocusLabel"].forEach((id) => setSvgVisible(id, false));
  }

  const l2BeamRadius = Math.max(Math.abs(topL2 - centerY), Math.abs(bottomL2 - centerY));
  const l1Fill = inputRadius / lensHalfPx;
  const l2Fill = l2BeamRadius / lensHalfPx;
  const beamOverfillsLens = l1Fill > 1 || l2Fill > 1;
  const lensTop = centerY - lensHalfPx;
  const lensBottom = centerY + lensHalfPx;
  const stateInfo = telescopeState(type, spacing, f1, f2, idealLength);

  setSvgText("telSvgTitle", type === "keplerian" ? "Keplerian Beam Expander" : "Galilean Beam Expander");
  setSvgText("telMetricSpacing", fmt(spacing, 5));
  setSvgText("telMetricCondition", type === "keplerian" ? "f1 + f2" : "f2 - |f1|");
  setSvgText("telMetricMagnification", `${fmt(mag, 4)}x`);
  setSvgText("telLens1Label", type === "keplerian" ? "L1 positive" : "L1 negative");
  setSvgText("telLens2Label", "L2 positive");
  setSvgText("telLens1F", `1 in aperture; f1 = ${fmt(f1, 5)} mm`);
  setSvgText("telLens2F", `1 in aperture; f2 = ${fmt(f2, 5)} mm`);
  setSvgText("telSpacingLabel", `d = ${fmt(spacing, 5)} mm`);
  setSvgText(
    "telInputSummary",
    `Lens aperture = 25.4 mm; L1 fill = ${fmt(l1Fill * 100, 4)}%; L2 fill = ${fmt(l2Fill * 100, 4)}%${beamOverfillsLens ? " OVERFILLED" : ""}`,
  );
  setSvgText("telStateText", stateInfo.message);

  setSvgAttr("telStateBox", { stroke: stateInfo.color });
  setSvgAttr("telLens1", { d: type === "keplerian" ? positiveLensPath(x1, lensTop, lensBottom, 22) : negativeLensPath(x1, lensTop, lensBottom, 20, 52) });
  setSvgAttr("telLens2", { d: positiveLensPath(x2, lensTop, lensBottom, 22) });
  document.querySelector("#telLens1")?.classList.toggle("tel-negative-lens", type === "galilean");
  document.querySelector("#telLens1")?.classList.toggle("tel-positive-lens", type === "keplerian");

  setSvgAttr("telLens1Label", { x: x1, y: lensTop - 18 });
  setSvgAttr("telLens2Label", { x: x2, y: lensTop - 18 });
  setSvgAttr("telLens1F", { x: x1, y: lensBottom + 24 });
  setSvgAttr("telLens2F", { x: x2, y: lensBottom + 24 });
  setSvgAttr("telSpacingLine", { x1, x2, y1: 512, y2: 512 });
  setSvgAttr("telSpacingLabel", { x: (x1 + x2) / 2, y: 530 });
  setSvgAttr("telDinLabel", { x: xStart + 2, y: Math.max(126, topIn - 10) });
  setSvgAttr("telDoutLabel", { x: Math.min(xEnd - 42, x2 + 110), y: Math.max(126, Math.min(topEnd, bottomEnd) - 16) });
  ["telBeamTop", "telBeamBottom", "telBeamFill", "telLens1", "telLens2"].forEach((id) => {
    document.querySelector(`#${id}`)?.classList.toggle("tel-overfill", beamOverfillsLens);
  });
  setSvgAttr("telBeamTop", { points: topPoints });
  setSvgAttr("telBeamBottom", { points: bottomPoints });
  setSvgAttr("telBeamFill", { points: fillPoints });
}

function updateTelescope() {
  const type = document.querySelector("#telType").value;
  const din = numberValue("telDin");
  const f1 = numberValue("telF1");
  const f2 = numberValue("telF2");
  const wavelengthM = numberValue("telWavelength") * 1e-9;
  const m2 = numberValue("telM2");
  const outputIds = ["telMag", "telDout", "telLength", "telRayleigh", "telLensFill", "telLensWarning"];
  if (din <= 0 || f1 <= 0 || f2 <= 0 || wavelengthM <= 0 || m2 <= 0) {
    outputIds.forEach((id) => setText(id, null));
    return;
  }

  const mag = f2 / f1;
  const idealLength = idealTelescopeSpacing(type, f1, f2);
  const spacing = configureTelescopeSpacingSlider(type, f1, f2, idealLength);
  const outputDiameterMm = din * mag;
  const outputRadiusM = (outputDiameterMm * 1e-3) / 2;
  const outputRayleighM = (Math.PI * outputRadiusM * outputRadiusM) / (m2 * wavelengthM);
  const l1Analysis = fNumberAnalysis(f1, din, DEFAULT_LENS_APERTURE_MM);
  const l2Analysis = fNumberAnalysis(f2, outputDiameterMm, DEFAULT_LENS_APERTURE_MM);

  setText("telMag", fmt(mag, 4), " x");
  setText("telDout", fmt(outputDiameterMm, 4), " mm");
  setText("telLength", idealLength > 0 ? fmt(idealLength, 4) : "check focal lengths", idealLength > 0 ? " mm" : "");
  setText("telRayleigh", formatLengthAuto(outputRayleighM));
  setText(
    "telLensFill",
    l1Analysis && l2Analysis ? `L1: ${fmt(l1Analysis.fill, 4)}%, L2: ${fmt(l2Analysis.fill, 4)}%` : null,
  );
  setText("telLensWarning", telescopeLensWarning(l1Analysis, l2Analysis));
  if (idealLength > 0 && Number.isFinite(spacing)) {
    updateTelescopeSvg(type, din, f1, f2, mag, idealLength, spacing);
  }
}

function updateFocus() {
  const beamDiameter = numberValue("focBeamDiameter");
  const m2 = numberValue("focM2");
  const wavelengthNm = numberValue("focWavelength");
  const fMm = numberValue("focFocal");
  const clearAperture = numberValue("focClearAperture");
  const outputIds = ["focSpotSize", "focLensFill"];

  if (beamDiameter <= 0 || m2 <= 0 || wavelengthNm <= 0 || fMm <= 0 || clearAperture <= 0) {
    outputIds.forEach((id) => setText(id, null));
    return;
  }

  const wavelengthUm = wavelengthNm / 1000;
  const spotSizeUm = (1.27 * m2 * wavelengthUm * fMm) / beamDiameter;
  const analysis = fNumberAnalysis(fMm, beamDiameter, clearAperture);

  setText("focSpotSize", fmt(spotSizeUm, 4), " um");
  setText("focLensFill", analysis ? fmt(analysis.fill, 5) : null, analysis ? " %" : "");
}

const detectorProfiles = {
  dataray_cmos: {
    coefficient: 127.63,
    sensor: "1 inch CMOS, 11.3 x 11.3 mm active area",
    resolution: "2048 x 2048, 5.5 x 5.5 um pixels",
    spectral: "355 - 1150 nm",
    condition: "ND-4, 40 us exposure, 85% ADC",
  },
};

function fmtPower(value) {
  return Number.isFinite(value) ? value.toFixed(2) : "--";
}

function chartCoord(value, minValue, maxValue, lowPixel, highPixel) {
  const logValue = Math.log10(value);
  const logMin = Math.log10(minValue);
  const logMax = Math.log10(maxValue);
  return lowPixel + ((logValue - logMin) / (logMax - logMin)) * (highPixel - lowPixel);
}

function updateDetectorChart(beamDiameter, powerLimit, coefficient) {
  const curve = document.querySelector("#detChartCurve");
  const point = document.querySelector("#detChartPoint");
  const label = document.querySelector("#detChartLabel");
  if (!curve || !point || !label) return;

  const chart = { left: 76, right: 666, top: 28, bottom: 224, minD: 0.05, maxD: 2, minP: 0.01, maxP: 1000 };
  const diameters = [0.05, 0.07, 0.1, 0.15, 0.2, 0.3, 0.4, 0.7, 1.0, 1.5, 2.0];
  const points = diameters
    .map((diameter) => {
      const power = coefficient * diameter * diameter;
      const x = chartCoord(diameter, chart.minD, chart.maxD, chart.left, chart.right);
      const y = chartCoord(power, chart.minP, chart.maxP, chart.bottom, chart.top);
      return `${fmt(x, 6)},${fmt(y, 6)}`;
    })
    .join(" ");
  curve.setAttribute("points", points);

  if (beamDiameter <= 0 || powerLimit <= 0) {
    point.style.opacity = "0";
    label.style.opacity = "0";
    return;
  }

  const clampedD = Math.min(Math.max(beamDiameter, chart.minD), chart.maxD);
  const clampedP = Math.min(Math.max(powerLimit, chart.minP), chart.maxP);
  const x = chartCoord(clampedD, chart.minD, chart.maxD, chart.left, chart.right);
  const y = chartCoord(clampedP, chart.minP, chart.maxP, chart.bottom, chart.top);
  point.setAttribute("cx", x);
  point.setAttribute("cy", y);
  point.style.opacity = "1";
  label.setAttribute("x", Math.min(x + 12, chart.right - 88));
  label.setAttribute("y", Math.max(y - 12, chart.top + 18));
  label.textContent = `${fmtPower(powerLimit)} mW`;
  label.style.opacity = "1";
}

function updateDetectorModelDetails(profile) {
  const details = document.querySelector("#detModelDetails");
  if (!details) return;
  details.hidden = !profile;
  if (!profile) return;

  setText("detSensorSpec", profile.sensor);
  setText("detResolutionSpec", profile.resolution);
  setText("detSpectralSpec", profile.spectral);
  setText("detConditionSpec", profile.condition);
}

function updateDetector() {
  const model = document.querySelector("#detModel")?.value || "dataray_cmos";
  const profile = detectorProfiles[model];
  const beamDiameter = numberValue("detBeam");

  updateDetectorModelDetails(profile);

  if (!profile || beamDiameter <= 0) {
    setText("detLimit", null);
    updateDetectorChart(0, 0, profile?.coefficient || 1);
    return;
  }

  const limit = profile.coefficient * beamDiameter * beamDiameter;
  setText("detLimit", fmtPower(limit), " mW");
  updateDetectorChart(beamDiameter, limit, profile.coefficient);
}




function syncGratingPair(sliderId, numberId, sourceId) {
  const slider = document.querySelector(`#${sliderId}`);
  const number = document.querySelector(`#${numberId}`);
  if (!slider || !number) return;
  if (sourceId === sliderId) number.value = slider.value;
  if (sourceId === numberId) slider.value = number.value;
}

function updateGratingSvg(thetaIDeg, thetaMDeg, order, evanescent) {
  const origin = { x: 130, y: 200 };
  const origin2 = { x: 130, y: 250 };
  const lineLength = 400;

  const setLine = (id, x1, y1, x2, y2) => setSvgAttr(id, { x1, y1, x2, y2 });
  const thetaIRad = degToRad(thetaIDeg);
  const dxI = Math.cos(thetaIRad) * lineLength;
  const dyI = -Math.sin(thetaIRad) * lineLength;

  setLine("graRayIn1", origin.x + dxI, origin.y + dyI, origin.x, origin.y);
  setLine("graRayIn2", origin2.x + dxI, origin2.y + dyI, origin2.x, origin2.y);

  const arcRadius = 100;
  const arcX = origin.x + arcRadius * Math.cos(thetaIRad);
  const arcY = origin.y - arcRadius * Math.sin(thetaIRad);
  setSvgAttr("graArcThetaI", { d: `M ${origin.x + arcRadius} ${origin.y} A ${arcRadius} ${arcRadius} 0 0 0 ${arcX} ${arcY}` });

  const labelRadius = 140;
  const labelX = origin.x + labelRadius * Math.cos(degToRad(thetaIDeg / 2));
  const labelY = origin.y - labelRadius * Math.sin(degToRad(thetaIDeg / 2));
  setSvgAttr("graThetaIBox", { x: labelX - 36, y: labelY - 15 });
  setSvgAttr("graLabelThetaI", { x: labelX, y: labelY + 4 });
  setSvgText("graLabelThetaI", `θi = ${fmt(thetaIDeg, 4)}°`);

  const dx0 = Math.cos(thetaIRad) * lineLength;
  const dy0 = Math.sin(thetaIRad) * lineLength;
  setLine("graRayM01", origin.x, origin.y, origin.x + dx0, origin.y + dy0);
  setLine("graRayM02", origin2.x, origin2.y, origin2.x + dx0, origin2.y + dy0);

  setSvgText("graLegendDiffractedText", `Diffracted (m=${fmt(order, 3)})`);
  const warning = document.querySelector("#graEvanescentNotice");
  if (warning) warning.style.display = evanescent ? "block" : "none";
  ["graRayDiff1", "graRayDiff2"].forEach((id) => setSvgVisible(id, !evanescent));
  if (evanescent) return;

  const thetaMRad = degToRad(thetaMDeg);
  const dxM = Math.cos(thetaMRad) * lineLength;
  const dyM = -Math.sin(thetaMRad) * lineLength;
  setLine("graRayDiff1", origin.x, origin.y, origin.x + dxM, origin.y + dyM);
  setLine("graRayDiff2", origin2.x, origin2.y, origin2.x + dxM, origin2.y + dyM);
}

function updateGrating() {
  const density = numberValue("graNumG");
  const wavelengthNm = numberValue("graNumLambda");
  const order = Math.max(1, Math.round(numberValue("graNumOrder")));
  const thetaIDeg = numberValue("graNumThetaI");

  syncGratingPair("graSlideG", "graNumG");
  syncGratingPair("graSlideLambda", "graNumLambda");
  syncGratingPair("graSlideThetaI", "graNumThetaI");

  if (density <= 0 || wavelengthNm <= 0 || order <= 0 || !Number.isFinite(thetaIDeg)) {
    setText("graOutA", null);
    setText("graOutThetaM", null);
    setText("graOutLittrow", null);
    setText("graOutDispersion", null);
    updateGratingSvg(0, 0, order || 1, true);
    return;
  }

  const grooveSpacingNm = 1e6 / density;
  const sinThetaI = Math.sin(degToRad(thetaIDeg));
  const sinThetaM = (order * wavelengthNm) / grooveSpacingNm - sinThetaI;
  const sinLittrow = (order * wavelengthNm) / (2 * grooveSpacingNm);
  const evanescent = Math.abs(sinThetaM) > 1;

  setText("graOutA", fmt(grooveSpacingNm, 5));

  if (evanescent) {
    setText("graOutThetaM", "Evanescent");
    setText("graOutDispersion", "0.00");
    updateGratingSvg(thetaIDeg, 0, order, true);
  } else {
    const thetaM = Math.asin(sinThetaM);
    const thetaMDeg = radToDeg(thetaM);
    const dispersion = (order / (grooveSpacingNm * Math.cos(thetaM))) * 1000;
    setText("graOutThetaM", fmt(thetaMDeg, 5), "°");
    setText("graOutDispersion", fmt(dispersion, 4));
    updateGratingSvg(thetaIDeg, thetaMDeg, order, false);
  }

  if (Math.abs(sinLittrow) > 1) {
    setText("graOutLittrow", "N/A");
  } else {
    setText("graOutLittrow", fmt(radToDeg(Math.asin(sinLittrow)), 5), "°");
  }
}


function amplifierEffectiveLengthRatio(pumpGeometry, gainDb) {
  const gainLinear = 10 ** (gainDb / 10);
  if (pumpGeometry === "co") {
    const roughCoTrend = 0.91 - 0.004 * gainDb;
    return Math.min(0.95, Math.max(0.75, roughCoTrend));
  }
  return (1 - 1 / gainLinear) / Math.log(gainLinear);
}

function gainRecoveryMedium() {
  const key = document.querySelector("#grMedium")?.value || "yb_fiber";
  return GAIN_RECOVERY_MEDIA[key] ? key : "yb_fiber";
}

function renderGainRecoveryPresets(preferredValue = null) {
  const presetSelect = document.querySelector("#grPumpPreset");
  const medium = GAIN_RECOVERY_MEDIA[gainRecoveryMedium()];
  if (!presetSelect || !medium) return;

  const options = [...medium.presets];
  presetSelect.innerHTML = "";
  options.forEach((preset) => {
    const option = document.createElement("option");
    option.value = preset.value;
    option.textContent = preset.label;
    presetSelect.append(option);
  });

  const selected = options.some((preset) => preset.value === preferredValue)
    ? preferredValue
    : medium.defaultPresetValue || medium.presets[0]?.value;
  if (selected) presetSelect.value = selected;
}

function renderGainRecoveryAreaPresets(preferredValue = null) {
  const areaSelect = document.querySelector("#grAreaPreset");
  const medium = GAIN_RECOVERY_MEDIA[gainRecoveryMedium()];
  if (!areaSelect || !medium) return;

  const options = [...medium.areaPresets];
  areaSelect.innerHTML = "";
  options.forEach((preset) => {
    const option = document.createElement("option");
    option.value = preset.value;
    option.textContent = preset.label;
    areaSelect.append(option);
  });

  const selected = options.some((preset) => preset.value === preferredValue)
    ? preferredValue
    : medium.defaultAreaValue || medium.areaPresets[0]?.value;
  if (selected) areaSelect.value = selected;
}

function currentGainRecoveryPreset() {
  const presetKey = document.querySelector("#grPumpPreset")?.value || "";
  const medium = GAIN_RECOVERY_MEDIA[gainRecoveryMedium()];
  return medium?.presets.find((preset) => preset.value === presetKey) || null;
}

function currentGainRecoveryAreaPreset() {
  const presetKey = document.querySelector("#grAreaPreset")?.value || "";
  const medium = GAIN_RECOVERY_MEDIA[gainRecoveryMedium()];
  return medium?.areaPresets.find((preset) => preset.value === presetKey) || null;
}

function applyGainRecoveryMedium() {
  const medium = GAIN_RECOVERY_MEDIA[gainRecoveryMedium()];
  if (!medium) return;
  renderGainRecoveryPresets();
  renderGainRecoveryAreaPresets();
  const lifetimeInput = document.querySelector("#grLifetime");
  if (lifetimeInput) lifetimeInput.value = medium.lifetimeMs;
  setGainRecoveryPreset();
  setGainRecoveryAreaPreset();
}

function setGainRecoveryPreset() {
  const preset = currentGainRecoveryPreset();
  if (!preset) return;
  const wavelengthInput = document.querySelector("#grPumpWavelength");
  const sigmaAbsInput = document.querySelector("#grSigmaAbs");
  const sigmaEmInput = document.querySelector("#grSigmaEm");
  if (wavelengthInput) wavelengthInput.value = preset.wavelengthNm;
  if (sigmaAbsInput) sigmaAbsInput.value = preset.sigmaAbsE25;
  if (sigmaEmInput) sigmaEmInput.value = preset.sigmaEmE25;
}

function setGainRecoveryAreaPreset() {
  const preset = currentGainRecoveryAreaPreset();
  if (!preset) return;
  const diameterInput = document.querySelector("#grCladdingDiameter");
  if (diameterInput) diameterInput.value = preset.diameterUm;
}

function updateGainRecovery() {
  const pumpPowerW = numberValue("grPumpPower");
  const wavelengthNm = numberValue("grPumpWavelength");
  const sigmaSumM2 = (numberValue("grSigmaAbs") + numberValue("grSigmaEm")) * 1e-25;
  const claddingDiameterM = numberValue("grCladdingDiameter") * 1e-6;
  const lifetimeS = numberValue("grLifetime") * 1e-3;

  if (
    pumpPowerW < 0 ||
    wavelengthNm <= 0 ||
    sigmaSumM2 <= 0 ||
    claddingDiameterM <= 0 ||
    lifetimeS <= 0
  ) {
    setText("grTauEff", null);
    return;
  }

  const claddingAreaM2 = (Math.PI * claddingDiameterM * claddingDiameterM) / 4;
  const photonEnergyJ = (PLANCK_CONSTANT * SPEED_OF_LIGHT) / (wavelengthNm * 1e-9);
  const pumpIntensity = pumpPowerW / claddingAreaM2;
  const denominator = pumpIntensity * sigmaSumM2 + photonEnergyJ / lifetimeS;
  const recoveryS = photonEnergyJ / denominator;

  setText("grTauEff", formatTimeAuto(recoveryS));
}

function updateAmplength() {
  const pumpGeometry = document.querySelector("#ampPumpGeometry")?.value || "counter";
  const energyJ = energyToJ(numberValue("ampEnergy"), document.querySelector("#ampEnergyUnit")?.value || "uj");
  const durationS = timeToSeconds(numberValue("ampPulseDuration"), document.querySelector("#ampDurationUnit")?.value || "ns");
  const wavelengthNm = numberValue("ampWavelength");
  const gainDb = numberValue("ampGainDb");
  const lengthM = numberValue("ampLength");
  const mfdUm = numberValue("ampMfd");
  const n2 = numberValue("ampN2") * 1e-20;
  const targetB = numberValue("ampTargetB") * Math.PI;
  const resultIds = [
    "ampBIntegral",
    "ampBOverPi",
    "ampPeakPower",
    "ampLeff",
    "ampRatio",
    "ampAeffResult",
    "ampTargetEnergy",
  ];

  if (
    energyJ <= 0 ||
    durationS <= 0 ||
    wavelengthNm <= 0 ||
    gainDb <= 0 ||
    lengthM <= 0 ||
    mfdUm <= 0 ||
    n2 <= 0 ||
    targetB <= 0
  ) {
    resultIds.forEach((id) => setText(id, null));
    return;
  }

  const leffRatio = amplifierEffectiveLengthRatio(pumpGeometry, gainDb);
  const leffM = lengthM * leffRatio;
  const aeffUm2 = Math.PI * (mfdUm / 2) ** 2;
  const aeffM2 = aeffUm2 * 1e-12;
  const k0 = (2 * Math.PI) / (wavelengthNm * 1e-9);
  const peakPowerW = energyJ / durationS;
  const bIntegral = (k0 * n2 * peakPowerW * leffM) / aeffM2;
  const targetEnergyJ = (targetB * aeffM2 * durationS) / (k0 * n2 * leffM);

  setText("ampBIntegral", fmt(bIntegral, 5), " rad");
  setText("ampBOverPi", fmt(bIntegral / Math.PI, 5), " π");
  setText("ampPeakPower", formatPowerAuto(peakPowerW));
  setText("ampLeff", fmt(leffM, 5), " m");
  setText("ampRatio", fmt(leffRatio, 5));
  setText("ampAeffResult", fmt(aeffUm2, 5), " um^2");
  setText("ampTargetEnergy", formatEnergyAuto(targetEnergyJ));
}

// d_clad is the distance between opposite flats for a regular octagon.
// The polish plane passes through the midpoints of two opposite flats.
function inPumpCladding(p, x, y) {
  const a = p.clad / 2000;
  if (!p.octagonal) return Math.hypot(x, y) <= a;
  return Math.abs(x) <= a && Math.abs(y) <= a && Math.abs(x) + Math.abs(y) <= Math.SQRT2 * a;
}

// Area in the square of the input unit. Between the incircle and circumcircle,
// the eight circular segments outside the flats do not overlap.
function pumpOverlapArea(p, image = Infinity) {
  const a = p.clad / 2, r = image / 2;
  if (!p.octagonal || r <= a) return Math.PI * Math.min(a, r) ** 2;
  if (r >= a / Math.cos(Math.PI / 8)) return 8 * a ** 2 * Math.tan(Math.PI / 8);
  return Math.PI * r ** 2 - 8 * (r ** 2 * Math.acos(a / r) - a * Math.sqrt(r ** 2 - a ** 2));
}

// Uniform circular near field and NA disk. At source radius r, write w = f₁·u
// for the input ray slope u scaled to mm. The two apertures and receiving NA
// cut disks out of the same w plane, so integrate their common area only once.
function pumpEfficiency(p, spot, passesAllAngles) {
  const { core, na, f1, f2, spacing, a1, a2, clad, accept } = p;
  const imageArea = Math.PI * (spot / 2) ** 2;
  if (passesAllAngles) return pumpOverlapArea(p, spot) / imageArea;
  const fraction = Math.min(1, clad / spot / (p.octagonal ? Math.cos(Math.PI / 8) : 1));
  const radius = f1 * na;
  const stop1 = a1 / 2, stop2 = a2 / 2, stopNA = f2 * accept;
  const steps = 128;
  let sum = 0, previousArea = 0;
  for (let i = 0; i < steps; i++) {
    // The relay stops are rotationally symmetric. Weight each image annulus
    // by the part inside the receiving cladding.
    const area = pumpOverlapArea(p, spot * fraction * (i + 1) / steps);
    const weight = (area - previousArea) / imageArea;
    previousArea = area;
    const t = (i + 0.5) / steps;
    const r = core / 2000 * fraction * t;
    const c2 = (spacing - f1) * r / f1;
    const cNA = (spacing - f1 - f2) * r / f1;
    const lo = Math.max(-radius, -r - stop1, c2 - stop2, cNA - stopNA);
    const hi = Math.min(radius, -r + stop1, c2 + stop2, cNA + stopNA);
    if (hi <= lo) continue;
    // Integrate vertical chords with cosine spacing to resolve the disk edges.
    for (let j = 0; j < steps; j++) {
      const theta = Math.PI * (j + 0.5) / steps;
      const x = (hi + lo - (hi - lo) * Math.cos(theta)) / 2;
      const h2 = Math.min(radius ** 2 - x ** 2, stop1 ** 2 - (x + r) ** 2,
        stop2 ** 2 - (x - c2) ** 2, stopNA ** 2 - (x - cNA) ** 2);
      sum += weight * (hi - lo) * Math.sin(theta) * Math.sqrt(Math.max(0, h2));
    }
  }
  return Math.min(previousArea / imageArea, sum / (steps * radius ** 2));
}

// Lengths in mm, angles in radians. The air chief ray goes through the center
// of the polished face. The fiber axis is z, the face is z = x tan(alpha).
function pumpCapGeometry(p) {
  const { length, diameter, polish, tilt, transmission, wallIndex = 1, depth = 0 } = p.cap;
  if (!(length > 0 && diameter > 0 && polish >= 0 && polish < 90)
      || !(depth >= 0 && depth <= length)
      || !(wallIndex >= 1 && Number.isFinite(wallIndex))
      || (transmission != null && !(transmission >= 0 && transmission <= 100))) return null;
  if (!(p.wave >= 210 && p.wave <= 3710)) return null;
  const n = fusedSilicaIndex(p.wave / 1000);
  const a = degToRad(polish);
  const radius = diameter / 2000;
  if (n * Math.sin(a) >= 1 || length <= radius * Math.tan(a)) return null;
  const required = Math.asin(n * Math.sin(a)) - a;
  const applied = tilt == null ? required : degToRad(tilt);
  const i = a + applied;
  if (!(Math.abs(i) < Math.PI / 2 && Math.abs(applied) < Math.PI / 2)) return null;
  const refracted = Math.asin(Math.sin(i) / n);
  const beta = tilt == null ? 0 : refracted - a;
  if (Math.abs(beta) >= Math.PI / 2) return null;
  // Coddington vergences of a plane interface. Use the midpoint of the
  // sagittal and tangential air settings, not a claim of diffraction focus.
  // Moving the focus changes the air gap, not the glass path to the splice.
  const sagittal = depth / (n * Math.cos(beta));
  const tangential = sagittal * (Math.cos(i) / Math.cos(refracted)) ** 2;
  const advance = (sagittal + tangential) / 2;
  const minF = advance + radius * Math.abs(Math.sin(i)) / Math.cos(a);
  return { n, wallIndex, length, depth, radius, a, applied, required, advance, minF,
    ca: Math.cos(a), sa: Math.sin(a), ci: Math.cos(i), si: Math.sin(i),
    transmission: transmission == null ? null : transmission / 100 };
}

// In a circular cylinder, specular reflection preserves dz, the incidence
// angle and the chord length. Rotate whole chords to handle repeated TIR.
function propagatePumpCap(ray, g, fy, dx, dy, dz, record) {
  const R = g.radius, path = (g.length - ray.fz) / dz;
  const x = ray.fx + path * dx, y = fy + path * dy;
  const transverse2 = dx*dx + dy*dy;
  ray.na = g.n * Math.sqrt(transverse2);
  ray.bounces = 0;
  if (x*x + y*y <= R*R || !transverse2) {
    ray.sx = x;
    ray.sy = y;
    return;
  }

  // First forward intersection with x² + y² = R², starting inside the face.
  const b = ray.fx * dx + fy * dy;
  const c = Math.max(0, R*R - ray.fx**2 - fy*fy);
  const root = Math.sqrt(b*b + transverse2*c);
  const first = b > 0 ? c / (root + b) : (root - b) / transverse2;
  const hx = ray.fx + first * dx, hy = fy + first * dy;
  const nx = hx / R, ny = hy / R;
  const cosI = root / R;
  if (record) ray.hits = [[hx, ray.fz + first * dz]];
  if (cosI <= 0 || g.n**2 * (1 - cosI**2) <= g.wallIndex**2) {
    ray.stop = "wall";
    return;
  }
  const vx = dx - 2*cosI*nx, vy = dy - 2*cosI*ny;
  const chord = 2 * R * cosI / transverse2;
  const rest = path - first;
  const extra = Math.max(0, Math.ceil(rest / chord) - 1);
  ray.bounces = 1 + extra;
  const last = rest - extra * chord;
  ray.sx = hx + last * vx;
  ray.sy = hy + last * vy;
  if (!extra) return;
  const turn = Math.atan2(chord * (nx*vy - ny*vx), R - chord*cosI);
  const angle = extra * turn, co = Math.cos(angle), si = Math.sin(angle);
  const sx = ray.sx;
  ray.sx = co * sx - si * ray.sy;
  ray.sy = si * sx + co * ray.sy;
  // Only the axial drawings need the vertices. Limit SVG detail, not the trace.
  if (record) {
    for (let j = 1; j <= Math.min(extra, 256); j++) {
      ray.hits.push([hx*Math.cos(j*turn) - hy*Math.sin(j*turn), ray.fz + (first + j*chord)*dz]);
    }
  }
}

// Trace from the pump face through both thin lenses. x and y are transverse
// coordinates perpendicular to the air axis until the first refracting surface.
function tracePumpRay(p, g, f, x, y, u, v, record = false) {
  const x1 = x + p.f1 * u, y1 = y + p.f1 * v;
  const x2 = x1 - p.spacing * x / p.f1, y2 = y1 - p.spacing * y / p.f1;
  const ray = { x, x1, x2 };
  if (x1*x1 + y1*y1 > (p.a1 / 2) ** 2 * (1 + 1e-12)) return { ...ray, stop: "L1" };
  if (x2*x2 + y2*y2 > (p.a2 / 2) ** 2 * (1 + 1e-12)) return { ...ray, stop: "L2" };
  const ux = -x / p.f1 - x2 / f, uy = -y / p.f1 - y2 / f;
  const gap = f - g.advance;
  const normal = g.ci - ux * g.si;
  if (normal <= 0) return { ...ray, stop: "face" };
  const h = (x2 + gap * ux) / normal;
  ray.fx = h * g.ca;
  ray.fz = h * g.sa;
  const fy = y2 + (gap + h * g.si) * uy;
  ray.rad = Math.hypot(ray.fx, fy);
  if (ray.rad > g.radius) return { ...ray, stop: "face" };

  // Snell's law preserves both tangential components of n times the unit direction.
  const norm = Math.sqrt(1 + ux*ux + uy*uy);
  const tx = (g.si + ux * g.ci) / (g.n * norm), ty = uy / (g.n * norm);
  const tn = Math.sqrt(1 - tx*tx - ty*ty);
  const dx = tx * g.ca - tn * g.sa, dz = tx * g.sa + tn * g.ca;
  const ci = normal / norm;
  const rs = (ci - g.n * tn) / (ci + g.n * tn);
  const rp = (g.n * ci - tn) / (g.n * ci + tn);
  ray.T = g.transmission ?? (1 - (rs*rs + rp*rp) / 2);
  if (dz <= 0) return { ...ray, stop: "wall" };
  propagatePumpCap(ray, g, fy, dx, ty, dz, record);
  if (ray.stop) return ray;
  if (!inPumpCladding(p, ray.sx, ray.sy)) ray.stop = "clad";
  else if (ray.na > p.accept) ray.stop = "na";
  return ray;
}

// A deterministic Halton sequence fills the near-field and angular disks
// independently. Reuse the same samples as the focal length slider moves.
let pumpDiskSamples;
function pumpSamples() {
  if (pumpDiskSamples) return pumpDiskSamples;
  function radical(i, base) {
    let result = 0;
    for (let scale = 1 / base; i; scale /= base) {
      result += (i % base) * scale;
      i = Math.floor(i / base);
    }
    return result;
  }
  pumpDiskSamples = new Float64Array(65536 * 4);
  for (let k = 0; k < pumpDiskSamples.length; k += 4) {
    const i = 1 + k / 4;
    const r = Math.sqrt(radical(i, 2)), phi = 2 * Math.PI * radical(i, 3);
    const s = Math.sqrt(radical(i, 5)), psi = 2 * Math.PI * radical(i, 7);
    pumpDiskSamples[k] = r * Math.cos(phi);
    pumpDiskSamples[k+1] = r * Math.sin(phi);
    pumpDiskSamples[k+2] = s * Math.cos(psi);
    pumpDiskSamples[k+3] = s * Math.sin(psi);
  }
  return pumpDiskSamples;
}

function tracePumpCap(p, g) {
  const losses = { lenses: 0, face: 0, reflection: 0, wall: 0, clad: 0, na: 0 };
  const samples = pumpSamples();
  const count = samples.length / 4;
  const radius = p.core / 2000;
  let direct = 0, reflected = 0, geometric = 0, maxRadius = 0, maxNA = 0, passed = 0;
  const spots = [];
  for (let k = 0; k < samples.length; k += 4) {
    const ray = tracePumpRay(p, g, p.f2, radius * samples[k], radius * samples[k+1],
      p.na * samples[k+2], p.na * samples[k+3]);
    if (ray.stop === "L1" || ray.stop === "L2") { losses.lenses++; continue; }
    maxRadius = Math.max(maxRadius, ray.rad ?? 0);
    if (ray.stop === "face") { losses.face++; continue; }
    losses.reflection += 1 - ray.T;
    if (ray.stop) losses[ray.stop] += ray.T;
    else {
      geometric++;
      if (ray.bounces) reflected += ray.T;
      else direct += ray.T;
    }
    if (ray.stop === "wall") continue;
    passed++;
    maxNA = Math.max(maxNA, ray.na);
    if (spots.length < 480) spots.push(ray);
  }
  // Interior samples estimate power but miss the true edge of the footprint.
  // Include the extrema in the polish plane when sizing the clear aperture.
  for (const x of [-radius, radius]) {
    for (const u of [-p.na, p.na]) {
      const edge = tracePumpRay(p, g, p.f2, x, 0, u, 0);
      maxRadius = Math.max(maxRadius, edge.rad ?? 0);
    }
  }
  for (const key in losses) losses[key] /= count;
  const incident = 1 - losses.lenses - losses.face;
  const faceLoss = incident > 0 ? losses.reflection / incident : null;
  const chief = tracePumpRay(p, g, p.f2, 0, 0, 0, 0);
  return { losses, faceLoss, direct: direct / count, reflected: reflected / count, efficiency: (direct + reflected) / count,
    chief, geometric: geometric / count, footprint: maxRadius * 2000,
    maxNA: passed ? maxNA : null, spots, gap: p.f2 - g.advance };
}

// Screen candidate focal lengths with on-axis and marginal rays in 3D.
// This range concerns geometric acceptance, before surface reflection.
function pumpCapRange(p, g, relay) {
  if (!relay.lens1OK || !relay.lens2OK) return null;
  const disk = [[0, 0]];
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    disk.push([Math.cos(a), Math.sin(a)]);
  }
  function fits(f) {
    for (const [x, y] of disk) {
      for (const [u, v] of disk) {
        if (tracePumpRay(p, g, f, x*p.core/2000, y*p.core/2000, u*p.na, v*p.na).stop) return false;
      }
    }
    return true;
  }
  function refine(pass, fail) {
    for (let i = 0; i < 18; i++) {
      const mid = (pass + fail) / 2;
      if (fits(mid)) pass = mid;
      else fail = mid;
    }
    return pass;
  }
  const low = g.minF * (1 + 1e-9);
  const high = 2 * relay.sizeMax;
  if (low >= high) return null;
  let previous = low, minF;
  for (let i = 0; i <= 256; i++) {
    const f = low * (high / low) ** (i / 256);
    if (fits(f)) {
      if (minF === undefined) minF = refine(f, previous);
    } else if (minF !== undefined) {
      return { minF, maxF: refine(previous, f) };
    }
    previous = f;
  }
  return null;
}

function pumpCoupling(p) {
  const { core, na, f1, f2, a1, a2, clad, accept, wave, spacing } = p;
  const positive = x => Number.isFinite(x) && x > 0;
  if (![core, na, f1, a1, a2, clad, accept, wave, spacing].every(positive)
      || na > 1 || accept > 1 || (f2 !== null && !positive(f2))) return null;

  const fits = (value, limit) => value <= limit * (1 + 1e-12);
  const beam = 2 * f1 * na;
  const divergence = core / f1; // µm / mm gives mrad, full angle
  const half = divergence / 2000; // Angular spread of the field centers, in radians
  const need1 = beam + core / 1000;
  const sizeMax = f1 * clad / core;
  // At fixed L, the footprint at L2 is independent of the candidate focal length.
  const offset = half * (spacing - f1);
  const need2 = beam + 2 * Math.abs(offset);
  // Solve beam/2 + |offset − half·f₂| ≤ accept·f₂ as two linear bounds.
  let minF = (beam / 2 + offset) / (accept + half);
  let naMax = Infinity;
  if (accept > half) minF = Math.max(minF, (beam / 2 - offset) / (accept - half));
  else if (accept < half) naMax = (offset - beam / 2) / (half - accept);
  else if (!fits(beam / 2, offset)) naMax = 0;
  const maxF = Math.min(sizeMax, naMax);
  if (![beam, divergence, need1, need2, sizeMax].every(positive) || !Number.isFinite(minF)) return null;
  const lens1OK = fits(need1, a1);
  const lens2OK = fits(need2, a2);
  const naPossible = minF > 0 && fits(minF, naMax);
  const feasible = lens1OK && lens2OK && naPossible && fits(minF, maxF);
  const range = { beam, divergence, need1, need2, minF, sizeMax, maxF, naMax,
    lens1OK, lens2OK, naPossible, feasible };
  if (p.cap) {
    range.cap = pumpCapGeometry(p);
    if (!range.cap) return null;
    range.capRange = pumpCapRange(p, range.cap, range);
  }
  if (f2 === null) return range;

  const mag = f2 / f1;
  const spot = core * mag;
  const focusNA = (beam / 2 + half * Math.abs(spacing - (f1 + f2))) / f2;
  if (![mag, spot, focusNA].every(positive)) return null;
  const sizeOK = fits(f2, sizeMax);
  const naOK = fits(focusNA, accept);
  if (range.cap) {
    const result = { ...range, mag, spot, focusNA, sizeOK, naOK };
    if (f2 <= range.cap.minF) return { ...result, tooClose: true };
    const trace = tracePumpCap(p, range.cap);
    return { ...result, trace, efficiency: trace.efficiency };
  }
  const efficiency = pumpEfficiency(p, spot, lens1OK && lens2OK && naOK);
  return { ...range, mag, spot, focusNA, sizeOK, naOK, efficiency };
}

function pumpPowerMetrics(power, p, relay) {
  const { core, na } = p;
  if (!Number.isFinite(power) || power < 0 || !(core > 0 && na > 0 && na <= 1)) return {};
  const radiusCm = core / 20000;
  const brightness = power / (Math.PI * radiusCm * na) ** 2 / 1e6;
  if (relay?.efficiency === undefined) return { brightness };

  const coupled = power * relay.efficiency;
  // An angled endcap can produce a decentered, noncircular spot. Use the full cladding area there.
  const areaCm2 = pumpOverlapArea(p, relay.cap ? Infinity : relay.spot) / 1e8;
  const irradiance = coupled / areaCm2 / 1000;
  return { brightness, coupled, irradiance };
}

function pumpPercent(value) {
  if (value === 0 || value >= 1 - 1e-12) return value === 0 ? "0%" : "100%";
  return value < 0.0005 ? "<0.1%" : value >= 0.9995 ? ">99.9%" : (100 * value).toFixed(1) + "%";
}

// Both diagrams use the same meridional paths and actual sidewall vertices.
function pumpSection(p, r) {
  const g = r.cap, rays = [];
  for (const edge of [-1, -0.5, 0, 0.5, 1]) {
    for (let j = -5; j <= 5; j++) {
      const ray = tracePumpRay(p, g, p.f2, edge * p.core / 2000, 0, p.na * j / 5, 0, true);
      if (ray.fx !== undefined) {
        const angle = g.applied + Math.atan(-ray.x / p.f1 - ray.x2 / p.f2);
        ray.slope = Math.tan(angle);
      }
      rays.push(ray);
    }
  }
  return rays;
}

function pumpRayColor(ray) {
  return ray.stop ? "#c54334" : ray.bounces ? "#7142ce" : "#bf7700";
}

function drawPumpZoom(p, r, rays) {
  const g = r.cap, svg = document.querySelector("#pcZoom");
  const center = 103, face = 169, joint = 475;
  const focusX = face + (joint - face) * g.depth / g.length;
  const half = 64 * g.radius / Math.max(g.radius, p.clad / 2000);
  const scale = half / g.radius;
  const clad = p.clad / 2000 * scale;
  // Keep the actual polish angle visible while magnifying transverse distances.
  const tilt = half * Math.tan(g.a);
  const entryX = x => face + tilt * x / g.radius;
  const y = x => center + x * scale;
  const lines = [], hits = [];
  for (const ray of rays) {
    if (ray.fx === undefined) continue;
    const x0 = entryX(ray.fx);
    const start = ray.fx - (ray.fz + g.length / 2) * ray.slope;
    let points = `12,${y(start)} ${x0},${y(ray.fx)}`;
    for (const [x, z] of ray.hits ?? []) {
      const bevel = x * Math.tan(g.a);
      const x1 = entryX(x) + (joint - entryX(x)) * (z - bevel) / (g.length - bevel);
      points += ` ${x1},${y(x)}`;
      hits.push(`<circle cx="${x1}" cy="${y(x)}" r="2.3" fill="${pumpRayColor(ray)}"/>`);
    }
    if (ray.sx !== undefined) points += ` ${joint},${y(ray.sx)}`;
    lines.push(`<polyline points="${points}" stroke="${pumpRayColor(ray)}" stroke-opacity="${ray.stop ? 0.54 : 0.86}"/>`);
  }
  svg.innerHTML = `
    <defs><clipPath id="pcZoomBounds"><rect x="10" y="32" width="595" height="142"/></clipPath></defs>
    <path d="M${face-tilt} ${center-half} H${joint} V${center+half} H${face+tilt} Z" fill="#ddf3fc" stroke="#33819c" stroke-width="1.6"/>
    <rect x="${joint}" y="${center-clad}" width="142" height="${2*clad}" fill="#b4ece4" stroke="#087f8c" stroke-width="1.6"/>
    <path d="M10 ${center} H617" stroke="#6d8188" stroke-dasharray="6 5"/>
    <g clip-path="url(#pcZoomBounds)" fill="none" stroke-width="1.5">${lines.join("")}${hits.join("")}</g>
    <path d="M${face-tilt} ${center-half} L${face+tilt} ${center+half}" stroke="#05759c" stroke-width="2.4"/>
    <path d="M${joint} 30 V176" stroke="#05616b" stroke-dasharray="4 3"/>
    <g transform="translate(${focusX} 0)">
      <path d="M0 35 V171" stroke="#135bd3" stroke-width="1.8" stroke-dasharray="4 4"/>
      <path d="M-6 27 H6 L0 37 Z M-6 179 H6 L0 169 Z" fill="#135bd3"/>
    </g>
    <g fill="#284558" text-anchor="middle" font-weight="700" font-size="15">
      <text x="51" y="20">Air</text>
      <text x="${face}" y="20">${fmt(p.cap.polish, 4)}° polish</text>
      <text x="320" y="20">Fused silica</text>
      <text x="${joint}" y="20">Splice</text>
      <text x="571" y="20">Cladding</text>
      <text x="91" y="197">Tilt ${fmt(radToDeg(g.applied), 4)}°</text>
      <text x="320" y="197">${fmt(g.length, 5)} mm</text>
      <text x="543" y="197">${fmt(p.clad, 5)} µm ${p.octagonal ? "flats" : "Ø"}</text>
    </g>`;
  svg.setAttribute("aria-label", `${g.length} mm silica endcap, ${p.cap.polish} degree polish. Nominal focus depth ${g.depth} mm. ${pumpPercent(r.trace.direct)} coupled directly and ${pumpPercent(r.trace.reflected)} after total internal reflection.`);
}

function showPumpCap(p, r, rays) {
  const { cap: g, trace: t } = r;
  drawPumpZoom(p, r, rays);
  setText("pcFocusLabel", g.depth === 0 ? "at the entrance" : g.depth === g.length ? "at the splice" : `${fmt(g.depth, 5)} mm from the entrance`);
  setText("pcRequired", fmt(radToDeg(g.required), 5), "°");
  setText("pcAirGap", fmt(t.gap, 5), " mm");
  setText("pcFootprint", fmt(t.footprint, 4), " µm");
  setText("pcOffset", t.chief.sx === undefined ? null : fmt(t.chief.sx*1000, 4), " µm");
  setText("pcClip", pumpPercent(t.losses.face));
  setText("pcCritical", g.wallIndex < g.n ? fmt(radToDeg(Math.asin(g.wallIndex / g.n)), 4) + "°" : "No TIR");
  const faceLabel = g.transmission === null ? "Fresnel loss" : "Face loss";
  setText("pcFaceNote", t.faceLoss === null ? "No sampled rays reach the face." :
    `${faceLabel} is ${pumpPercent(t.faceLoss)} of the power incident on the face. All shares above refer to pump output.`);
  setText("pcClipNote", t.losses.face
    ? `The beam needs Ø ${fmt(t.footprint, 4)} µm at the Ø ${fmt(p.cap.diameter, 5)} µm entrance. Rays that miss the face cannot reflect inside the endcap.`
    : t.faceLoss === null ? "" : "All sampled rays passing both lenses reach the polished face.");
  document.querySelector("#pcFootprint").classList.toggle("pc-warn", t.footprint > p.cap.diameter);
  setText("pcTotal", pumpPercent(t.efficiency));
  const rows = [
    ["Direct coupling", t.direct, "#bf7700"],
    ["After TIR", t.reflected, "#7142ce"],
    ["Lens apertures", t.losses.lenses, "#7893a0"],
    ["Missed face", t.losses.face, "#d66043"],
    [faceLabel, t.losses.reflection, "#009784"],
    ["Wall escape", t.losses.wall, "#c54c81"],
    ["Outside cladding", t.losses.clad, "#5284d6"],
    ["Outside NA", t.losses.na, "#485b76"],
  ];
  document.querySelector("#pcLossBar").innerHTML = rows.map(([, share, color]) =>
    `<span style="width:${100*share}%;background:${color}"></span>`).join("");
  document.querySelector("#pcLosses").innerHTML = rows.map(([name, share, color]) =>
    `<div><dt style="--dot:${color}">${name}</dt><dd>${pumpPercent(share)}</dd></div>`).join("");
}

function drawPumpPath(p, r, spacingLabel) {
  const svg = document.querySelector("#pcPath");
  const start = 68;
  const end = 852;
  // Reserve label space even when one segment is much shorter than the others.
  const free = (end - start - 2 * 135 - 210) / (p.f1 + p.spacing + p.f2);
  const l1 = start + 135 + p.f1 * free;
  const l2 = end - 135 - p.f2 * free;
  const mid = (l1 + l2) / 2;
  const scale = 59 / Math.max(5, r.need1, r.need2, p.clad / 1000);
  const core = scale * (p.core / 1000);
  const clad = scale * (p.clad / 1000);
  const beam = scale * r.beam;
  const color = r.sizeOK ? "#c2790b" : "#b43c27";
  const faceScale = 55 / Math.max(p.clad, r.spot);
  const cladSize = `${p.octagonal ? "" : "Ø "}${fmt(p.clad, 5)} µm${p.octagonal ? " flats" : ""}`;
  function claddingOutline(a) {
    const b = a * Math.tan(Math.PI / 8);
    const shape = p.octagonal
      ? `<polygon points="${-b},${-a} ${b},${-a} ${a},${-b} ${a},${b} ${b},${a} ${-b},${a} ${-a},${b} ${-a},${-b}"/>`
      : `<circle r="${a}"/>`;
    return `<g transform="translate(1012 0)" fill="#e2f7f4" stroke="#087f8c" stroke-width="2.5">${shape}</g>`;
  }
  const label = (x, y, text) => `<text x="${x}" y="${y}">${text}</text>`;
  function lens(x, aperture, ok) {
    const radius = Math.min(73, aperture * scale);
    return `<ellipse cx="${x}" cy="0" rx="11" ry="${radius}" fill="url(#pcGlass)" stroke="${ok ? "#087f8c" : "#b43c27"}" stroke-width="2"/>`;
  }

  // After L1 each source point sends a bundle with slope −y/f₁.
  const lines = [];
  let receiver, faceView, capOutline = "";
  if (r.cap) {
    const g = r.cap, t = r.trace;
    const rays = pumpSection(p, r);
    showPumpCap(p, r, rays);
    const ca = Math.cos(g.applied), sa = Math.sin(g.applied);
    const span = Math.min(90, 34 + 150 * g.length / (t.gap + g.length));
    const face = end - span;
    const capScale = Math.min(2 * scale, 58 / (Math.max(g.radius, p.clad / 2000) + g.length*Math.abs(sa)));
    const point = (x, z) => `${face + span * z * ca / g.length + capScale * x * sa},${capScale * (x*ca - z*sa)}`;
    const edge = g.radius * Math.tan(g.a);
    const axisY = -capScale * g.length * sa;
    const centerX = face + span * ca;
    const focusX = face + (centerX - face) * g.depth / g.length;
    const focusY = axisY * g.depth / g.length;
    const height = capScale * p.clad / 2000;
    receiver = `
      <polygon points="${point(-g.radius,-edge)} ${point(g.radius,edge)} ${point(g.radius,g.length)} ${point(-g.radius,g.length)}" fill="#cdeaf7" stroke="#137997" stroke-width="1.6"/>
      <path d="M${focusX} ${focusY - g.radius * capScale - 4} l-6 -10 h12 Z" fill="#135bd3"/>
      <g transform="translate(${centerX} ${axisY}) rotate(${-radToDeg(g.applied)})">
        <rect y="${-height-6}" width="51" height="${2*height+12}" rx="3" fill="#d2dee1"/>
        <rect y="${-height}" width="51" height="${2*height}" fill="#087f8c"/>
      </g>`;
    for (const ray of rays) {
      let points = `${start},${2*scale*ray.x} ${l1},${2*scale*ray.x1}`;
      if (ray.stop !== "L1") points += ` ${l2},${2*scale*ray.x2}`;
      if (ray.stop === "face" && ray.fx !== undefined) {
        points += ` ${face},${capScale * (ray.x2 - t.gap * (ray.x/p.f1 + ray.x2/p.f2))}`;
      } else if (ray.fx !== undefined) points += " " + point(ray.fx, ray.fz);
      for (const [x, z] of ray.hits ?? []) points += " " + point(x, z);
      if (ray.sx !== undefined) points += " " + point(ray.sx, g.length);
      lines.push(`<polyline points="${points}" stroke="${pumpRayColor(ray)}" opacity="${ray.stop ? 0.28 : 0.82}"/>`);
    }
    const zoom = 59 / Math.max(p.clad/2000, ...t.spots.map(q => Math.hypot(q.sx, q.sy)));
    if (g.radius * zoom <= 72) {
      capOutline = `<circle cx="1012" r="${g.radius*zoom}" fill="none" stroke="#4959b9" stroke-width="1.6" stroke-dasharray="4 3"/>`;
    }
    faceView = claddingOutline(p.clad / 2000 * zoom) +
      t.spots.map(q => `<circle cx="${1012+q.sy*zoom}" cy="${q.sx*zoom}" r="1.55" fill="${pumpRayColor(q)}"/>`).join("") + capOutline;
  } else {
    receiver = `<rect x="${end}" y="-${clad + 7}" width="53" height="${2*clad + 14}" rx="3" fill="#d2dee1"/>
      <rect x="${end}" y="-${clad}" width="53" height="${2*clad}" fill="#087f8c"/>`;
    faceView = claddingOutline(p.clad * faceScale) +
      `<circle cx="1012" r="${r.spot * faceScale}" fill="${color}" fill-opacity=".25" stroke="${color}" stroke-width="2" stroke-dasharray="5 3"/>`;
    for (const source of [-core, core]) {
      const image = -source * r.mag;
      for (const angle of [-1, -0.5, 0, 0.5, 1]) {
        const y1 = source + beam * angle;
        const y2 = y1 - source * (p.spacing / p.f1);
        let points = `${start},${source} ${l1},${y1}`;
        const hit1 = !r.lens1OK && Math.abs(y1) > p.a1 * scale;
        const hit2 = !r.lens2OK && Math.abs(y2) > p.a2 * scale;
        if (!hit1) points += ` ${l2},${y2}`;
        if (!hit1 && !hit2) points += ` ${end},${image}`;
        lines.push(`<polyline points="${points}" stroke="${hit1 || hit2 ? "#b43c27" : "#cc8516"}"/>`);
      }
    }
  }
  svg.innerHTML = `
    <defs>
      <linearGradient id="pcGlass">
        <stop stop-color="#79ced8"/><stop offset=".55" stop-color="#eefafa"/><stop offset="1" stop-color="#8dd6dc"/>
      </linearGradient>
    </defs>
    <g transform="translate(0 114)">
      <path d="M14 0 H905" stroke="#89979b" stroke-dasharray="5 5"/>
      <rect x="14" y="-${core + 7}" width="54" height="${2 * core + 14}" rx="3" fill="#d2dee1"/>
      <rect x="14" y="-${core}" width="54" height="${2 * core}" fill="#c2790b"/>
      ${receiver}
      ${lens(l1, p.a1, r.lens1OK)}
      ${lens(l2, p.a2, r.lens2OK)}
      <g fill="none" stroke-width="1.6" stroke-opacity=".85">${lines.join("")}</g>
      <path d="M${l2 - 19} -${scale * r.need2} v${scale * r.need2 * 2} m-5 0 h10 m-10 -${scale * r.need2 * 2} h10" stroke="#73572b" fill="none"/>
      <path d="M924 -92 V92" stroke="#ded6c9"/>
      ${faceView}
    </g>
    ${label(start, 23, "Pump fiber")}${label(l1, 23, "L1 · Collimate")}${label(mid, 23, `L = ${spacingLabel}`)}
    ${label(l2, 23, "L2 · Focus")}${label(end, 23, r.cap ? "Endcap" : "Gain fiber")}${label(1012, 23, r.cap ? "Splice" : "End face")}
    <g class="pc-values">
      ${label(start, 215, `${fmt(p.wave, 5)} nm`)}${label(l1, 215, `f₁ = ${fmt(p.f1, 5)} mm`)}
      ${label(mid, 215, `Ø ${fmt(r.need2, 5)} mm at L2`)}${label(l2, 215, `f₂ = ${fmt(p.f2, 5)} mm`)}
      ${label(end, 215, r.cap ? `${fmt(r.cap.length, 4)} mm · ${fmt(p.cap.polish, 4)}°` : `NA ≤ ${fmt(p.accept, 4)}`)}${label(1012, 215, r.cap ? cladSize : `Ø ${fmt(r.spot, 5)} µm`)}
    </g>`;
  const shape = p.octagonal ? "octagon" : "circle";
  svg.setAttribute("aria-label", `Lens spacing ${spacingLabel}. Beam diameter ${fmt(r.need2, 5)} mm at L2. Nominal air image ${fmt(r.spot, 5)} µm. Inner cladding ${shape}, ${cladSize}.`);
  const legend = r.cap ? "Blue marker = nominal focus · Gold = direct · Purple = coupled after TIR · Red = rejected" + (capOutline ? " · Dashed blue circle = silica endcap" : "") :
    "Ideal relay · Dashed circle = pump image" + (!r.lens1OK || !r.lens2OK ? " · Red rays stop at the clipping aperture" : "");
  setText("pcCaption", `${legend} · Teal ${shape} = inner cladding`);
}

function showPumpRange(p, r, sliding) {
  const { sizeMax, naMax } = r;
  const { minF, maxF } = r.capRange ?? r;
  const feasible = r.cap ? !!r.capRange : r.feasible;
  setText("pcRangeLabel", r.cap ? "Full geometric capture · f₂ including TIR" : "Focus lens range for full capture · f₂");
  const atLimit = Math.abs(maxF - minF) <= minF * 1e-12;
  const digits = r.cap ? 4 : 7;
  const range = atLimit ? `${fmt(minF, digits)} mm only` : `${fmt(minF, digits)} – ${fmt(maxF, digits)} mm`;
  setText("pcRange", feasible ? range : r.cap ? "No full-capture range found" : "No f₂ captures all rays");
  const limits = [`Image size requires ≤ ${fmt(sizeMax, 7)} mm`];
  if (r.naPossible) {
    limits.unshift(`NA requires ≥ ${fmt(minF, 7)} mm` + (naMax < sizeMax ? ` and ≤ ${fmt(naMax, 7)} mm` : ""));
  }
  setText("pcLimits", r.cap ? "Marginal-ray scan · L2 to face distance adjusts with f₂" : limits.join(" · "));
  const warnings = [];
  if (r.cap) {
    const loss = r.trace?.losses;
    if (r.tooClose) warnings.push(`Increase f₂ above ${fmt(r.cap.minF, 5)} mm to clear the endcap.`);
    if (loss?.face) warnings.push("The entrance clips the beam.");
    if (r.cap.transmission === 0) warnings.push("Face transmission is zero.");
    if (loss?.wall) warnings.push("Some rays escape through the sidewall.");
    if (loss?.clad) warnings.push("Some rays miss the cladding.");
    if (loss?.na) warnings.push("Some rays exceed the cladding NA.");
    if (!feasible && p.f2 === null) warnings.push("Check endcap diameter, tilt and cladding limits.");
  } else {
    if (!r.naPossible) warnings.push("No focal length meets the NA limit at this spacing.");
    else if (minF > sizeMax * (1 + 1e-12)) warnings.push("The NA and image size limits do not overlap.");
    if (feasible && r.naOK === false) warnings.push(p.f2 < minF ? "Increase f₂ to meet the NA limit." : "Decrease f₂ to meet the NA limit.");
    if (feasible && r.sizeOK === false) warnings.push("Decrease f₂ to fit the image.");
  }
  if (!r.lens1OK) warnings.push("L1 clips the beam.");
  if (!r.lens2OK) warnings.push("L2 clips the beam at this spacing.");
  const status = document.querySelector("#pcStatus");
  status.classList.toggle("pc-warn", warnings.length > 0);
  status.textContent = warnings.length ? warnings.join(" ") :
    p.f2 === null ? "Enter f₂ to see the ray path and efficiency." :
    r.cap ? "All sampled rays meet the geometric limits." : "Image, NA and both apertures fit.";

  if (p.f2 === null) return;
  setText("pcCurrent", fmt(p.f2, 7), " mm");
  if (sliding) return;
  const slide = document.querySelector("#pcSlide");
  const low = Math.min(p.f2, minF > 0 ? minF / 2 : sizeMax / 2, sizeMax / 2);
  const high = Math.max(p.f2, 1.5 * minF, 1.5 * sizeMax, r.cap ? 1.5 * r.cap.minF : 0);
  slide.min = low;
  slide.max = high;
  slide.value = p.f2;
  const pct = f => 100 * (f - low) / (high - low);
  slide.style.background = feasible
    ? `linear-gradient(to right, var(--line) ${pct(minF)}%, var(--teal) ${pct(minF)}% ${pct(maxF)}%, var(--line) ${pct(maxF)}%)`
    : "var(--line)";
  setText("pcLow", fmt(low, 5), " mm");
  setText("pcHigh", fmt(high, 5), " mm");
}

function updatePumpCoupling(sliding = false) {
  const focus = document.querySelector("#pcF2");
  const spacingCm = numberValue("pcSpacing");
  const p = {
    core: numberValue("pcCore"), na: numberValue("pcNA"), wave: numberValue("pcWave"),
    f1: numberValue("pcF1"), f2: focus.value || focus.validity.badInput ? focus.valueAsNumber : null,
    spacing: spacingCm * 10, // The ray model uses mm.
    a1: numberValue("pcA1"), a2: numberValue("pcA2"),
    clad: numberValue("pcClad"), accept: numberValue("pcAccept"),
    octagonal: document.querySelector("#pcOctagonal").checked,
  };
  const enabled = document.querySelector("#pcCapEnabled").checked;
  const auto = document.querySelector("#pcAutoTilt").checked;
  const tilt = document.querySelector("#pcTilt");
  const transmission = document.querySelector("#pcTransmission");
  document.querySelector("#pcCapFields").hidden = !enabled;
  document.querySelector("#pcAutoLabel").hidden = !enabled;
  document.querySelector("#pcCapNotes").hidden = !enabled;
  tilt.readOnly = auto;
  if (enabled) {
    const depth = document.querySelector("#pcDepth");
    const slide = document.querySelector("#pcDepthSlide");
    const length = numberValue("pcLength");
    if (length > 0 && length !== Number(depth.max)) {
      if (depth.valueAsNumber === Number(depth.max) || depth.valueAsNumber > length) depth.value = length;
      depth.max = slide.max = length;
    }
    slide.value = depth.value;
    setText("pcAtSplice", `Splice · ${fmt(length, 5)} mm`);
    document.querySelector("#pcAtFace").setAttribute("aria-pressed", depth.valueAsNumber === 0);
    document.querySelector("#pcAtSplice").setAttribute("aria-pressed", depth.valueAsNumber === length);
    p.cap = {
      length, depth: depth.valueAsNumber, diameter: numberValue("pcDiameter"),
      wallIndex: numberValue("pcWallIndex"),
      polish: document.querySelector("#pcPolish").valueAsNumber,
      tilt: auto ? null : tilt.valueAsNumber,
      transmission: transmission.value || transmission.validity.badInput ? transmission.valueAsNumber : null,
    };
  }
  const r = pumpCoupling(p);
  if (auto) tilt.value = r?.cap ? Number(radToDeg(r.cap.required).toFixed(4)) : "";
  setText("pcIndex", r?.cap ? `Silica n = ${fmt(r.cap.n, 6)}` : "");
  setText("pcCladLabel", p.octagonal ? "Flat to flat (µm)" : "Inner clad Ø (µm)");
  document.querySelector("#pcAreaFormula").innerHTML = !enabled ? "A<sub>overlap</sub>" :
    p.octagonal ? "2 tan(π/8) d<sub>clad</sub>²" : "π d<sub>clad</sub>² / 4";
  setText("pcAreaNote", enabled ? "Mean coupled irradiance uses the full inner cladding area at the splice." :
    "Mean coupled irradiance uses the overlap of the ideal image and the inner cladding.");
  const power = document.querySelector("#pcPower");
  const metrics = pumpPowerMetrics(power.valueAsNumber, p, r);
  setText("pcBrightness", fmt(metrics.brightness, 5));
  setText("pcCoupled", fmt(metrics.coupled, 5));
  setText("pcIrradiance", fmt(metrics.irradiance, 5));
  setText("pcPowerHelp", !power.validity.valid ? "Enter a nonnegative power in watts." :
    metrics.brightness !== undefined && metrics.coupled === undefined ? "Complete the lens inputs to calculate coupled power." :
    "Use the optical power at the pump fiber output, before L1.");
  document.querySelector("#pcError").hidden = !!r;
  document.querySelector("#pcOutput").hidden = !r;
  if (!r) {
    setText("pcError", !(p.spacing > 0) ? "Enter a lens spacing greater than zero in cm." :
      enabled && !(p.wave >= 210 && p.wave <= 3710) ? "Use 210–3710 nm for the silica dispersion model." :
      enabled && !(p.cap.wallIndex >= 1) ? "Enter the refractive index outside the sidewall (1 for air or higher)." :
      enabled && p.cap.length > 0 && !(p.cap.depth >= 0 && p.cap.depth <= p.cap.length) ? `Enter a focus depth between 0 and ${p.cap.length} mm.` :
      enabled && !pumpCapGeometry(p) ? "Check endcap dimensions, tilt and transmission (0–100%). The bevel must fit the endcap and n sin α must be below 1." :
      "Use positive values and NAs up to 1 in air. Leave f₂ blank to calculate the range alone.");
    return;
  }
  showPumpRange(p, r, sliding);
  document.querySelector("#pcDetail").hidden = !r.trace;
  document.querySelector("#pcSliderPanel").hidden = p.f2 === null;
  document.querySelectorAll(".pc-diagram, .pc-results").forEach((item) => {
    item.hidden = p.f2 === null || !!r.tooClose;
  });
  if (p.f2 === null || r.tooClose) return;
  setText("pcEfficiencyLabel", enabled ? "Geometric coupling" : "Coupling efficiency");
  setText("pcEfficiencyNote", enabled ? "Before face transmission losses" : "Geometric estimate · Uniform core and NA fill");
  setText("pcEfficiency", pumpPercent(enabled ? r.trace.geometric : r.efficiency));
  setText("pcBeam", fmt(r.beam, 5), " mm");
  setText("pcAngle", fmt(r.divergence, 5), " mrad full angle");
  setText("pcSpot", fmt(r.spot, 5), " µm");
  setText("pcSpotLabel", enabled ? "Nominal air image Ø" : "Pump image Ø");
  setText("pcNALabel", enabled ? "Max NA at splice" : "Max launch NA");
  const launch = enabled ? r.trace.maxNA : r.focusNA;
  setText("pcFocusNA", launch > 1 ? "> 1" : fmt(launch, 5));
  const spacingLabel = `${fmt(spacingCm, 5)} cm`;
  setText("pcSeparation", `Fixed spacing ${spacingLabel}`);
  function check(id, ok, message) {
    setText(id, message);
    document.querySelector("#" + id).classList.toggle("pc-warn", !ok);
  }
  check("pcAtL2", r.lens2OK, `${fmt(r.need2, 5)} mm`);
  check("pcSizeCheck", enabled || r.sizeOK, enabled ? `${fmt(r.mag, 5)}× · Before refraction` :
    `${fmt(r.mag, 5)}× · ${r.sizeOK ? "Fits" : "Exceeds"} ${p.clad} µm cladding`);
  check("pcNACheck", launch != null && launch <= p.accept, launch == null ? "No direct rays" :
    `${launch <= p.accept ? "Within" : "Exceeds"} NA ${p.accept}`);
  drawPumpPath(p, r, spacingLabel);
}

function updateCalculators() {
  updateVNumber();
  updatePer();
  updateCollimation();
  updateFeedback();
  updateAngledCleave();
  updateAmplength();
  updateGainRecovery();
  updateFNumber();
  updateEnergyPower();
  updatePulseBandwidth();
  updateCavity();
  updateTelescope();
  updateRayleigh();
  updateEndcap();
  updateFocus();
  updateDetector();
  updateGrating();
}

function bindEvents() {
  const depth = document.querySelector("#pcDepth");
  for (const id of ["pcAtFace", "pcAtSplice"]) {
    document.querySelector("#" + id).addEventListener("click", () => {
      depth.value = id === "pcAtFace" ? 0 : depth.max;
      updatePumpCoupling();
    });
  }
  document.querySelector("#calc-pump").addEventListener("input", (event) => {
    if (event.target.id === "pcDepthSlide") {
      const z = event.target.valueAsNumber;
      depth.value = z === Number(depth.max) ? z : Number(z.toFixed(3));
    }
    if (event.target.id === "pcAutoTilt" && !event.target.checked) {
      document.querySelector("#pcTilt").value = 0;
    }
    if (event.target.id === "pcSlide") {
      document.querySelector("#pcF2").value = Number(event.target.valueAsNumber.toPrecision(6));
    }
    updatePumpCoupling(event.target.id === "pcSlide");
  });
  updatePumpCoupling();

  document.querySelectorAll(".calc-tab").forEach((button) => {
    button.addEventListener("click", () => switchCalculator(button.dataset.calculator));
  });

  document.querySelector("#backToHome")?.addEventListener("click", showHome);

  document.querySelectorAll(".beam-mode-tab").forEach((button) => {
    button.addEventListener("click", () => switchCalculator(button.dataset.calculatorTarget));
  });

  ["telType", "telF1", "telF2", "telWavelength", "telM2"].forEach((id) => {
    const control = document.querySelector(`#${id}`);
    const resetSpacing = () => {
      state.telescopeSpacingMode = "auto";
      state.telescopeSignature = "";
    };
    control?.addEventListener("input", resetSpacing);
    control?.addEventListener("change", resetSpacing);
  });

  const telSpacing = document.querySelector("#telSpacing");
  telSpacing?.addEventListener("input", () => {
    state.telescopeSpacingMode = "manual";
  });

  document.querySelector("#telSpacingReset")?.addEventListener("click", () => {
    state.telescopeSpacingMode = "auto";
    state.telescopeSignature = "";
    updateCalculators();
  });

  [
    ["graSlideG", "graNumG"],
    ["graSlideLambda", "graNumLambda"],
    ["graSlideThetaI", "graNumThetaI"],
  ].forEach(([sliderId, numberId]) => {
    const slider = document.querySelector(`#${sliderId}`);
    const number = document.querySelector(`#${numberId}`);
    slider?.addEventListener("input", () => {
      syncGratingPair(sliderId, numberId, sliderId);
      updateGrating();
    });
    number?.addEventListener("input", () => {
      syncGratingPair(sliderId, numberId, numberId);
      updateGrating();
    });
  });

  document.querySelector("#graNumOrder")?.addEventListener("input", updateGrating);

  document.querySelector("#grMedium")?.addEventListener("change", () => {
    applyGainRecoveryMedium();
    updateCalculators();
  });

  document.querySelector("#grPumpPreset")?.addEventListener("change", () => {
    setGainRecoveryPreset();
    updateCalculators();
  });

  document.querySelector("#grAreaPreset")?.addEventListener("change", () => {
    setGainRecoveryAreaPreset();
    updateCalculators();
  });

  document.querySelectorAll(".calc-input").forEach((input) => {
    input.addEventListener("input", updateCalculators);
    input.addEventListener("change", updateCalculators);
  });
}

bindEvents();
applyGainRecoveryMedium();
showHome();
updateCalculators();
