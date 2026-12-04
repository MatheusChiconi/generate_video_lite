const presets = new Set(['off', 'subtle', 'promo']);
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Shared by the simple compiler and the compiled-plan validator in a copied project.
export function validateMotion(motion, cutIds) {
  if (motion === undefined || presets.has(motion)) return [];
  if (!isObject(motion)) {
    return ['motion: use "off", "subtle", "promo" ou um objeto com preset/overrides.'];
  }

  const problems = [];
  for (const key of Object.keys(motion)) {
    if (key !== 'preset' && key !== 'overrides') {
      problems.push(`motion.${key}: remova esta chave. Use apenas preset e overrides.`);
    }
  }
  if (Object.hasOwn(motion, 'preset') && !presets.has(motion.preset)) {
    problems.push('motion.preset: use "off", "subtle" ou "promo".');
  }
  if (Object.hasOwn(motion, 'overrides')) {
    if (!isObject(motion.overrides)) {
      problems.push('motion.overrides: use um objeto com IDs dos cortes como chaves.');
    } else {
      for (const [id, preset] of Object.entries(motion.overrides)) {
        const path = `motion.overrides[${JSON.stringify(id)}]`;
        if (!cutIds.has(id)) problems.push(`${path}: use um ID de corte existente ou remova este override.`);
        if (!presets.has(preset) && preset !== 'none') {
          problems.push(`${path}: use "off", "none", "subtle" ou "promo".`);
        }
      }
    }
  }
  return problems;
}
