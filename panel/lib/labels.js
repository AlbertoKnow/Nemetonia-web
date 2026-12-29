// What the panel calls each field and value, in Spanish.
export const FIELD = {
  adult_size_cm: 'Tamaño adulto (cm)', min_volume_l: 'Volumen mínimo (L)', care_level: 'Dificultad', temperament: 'Temperamento',
  flow_lph: 'Caudal (L/h)', power_w: 'Potencia (W)', max_volume_l: 'Hasta cuántos litros', media_volume_l: 'Material filtrante (L)',
  length_cm: 'Largo (cm)', width_cm: 'Ancho (cm)', height_cm: 'Alto (cm)', dimensions: 'Medidas',
  temperature: 'Temperatura (°C)', ph: 'pH', gh: 'GH (°dGH)', kh: 'KH (°dKH)', air_temperature: 'Temperatura del aire (°C)', humidity: 'Humedad (%)',
  salinity: 'Salinidad (ppt)', ammonia: 'Amoniaco (mg/L)', nitrite: 'Nitrito (mg/L)', nitrate: 'Nitrato (mg/L)', phosphate: 'Fosfato (mg/L)', calcium: 'Calcio (mg/L)', magnesium: 'Magnesio (mg/L)',
  min: 'Mínimo', max: 'Máximo', ideal_min: 'Ideal desde', ideal_max: 'Ideal hasta', rationale: 'Cómo se eligió', value: 'Valor', note: 'Nota',
  names: 'Nombres', es: 'Español', en: 'Inglés', common: 'Nombre común', other: 'Otros nombres, separados por coma', description: 'Descripción', scientific_name: 'Nombre científico',
  name: 'Nombre', website: 'Página web', lines: 'Líneas', kind: 'Qué es', equipment_kind: 'Tipo', supply_category: 'Tipo', unit: 'Unidad',
  published: 'Visible en la app', photos: 'Fotos', habitats: 'Hábitat', water_types: 'Tipo de agua', taxon_group: 'Grupo',
  model: 'Modelo', line: 'Línea', aliases: 'También se busca como, separado por coma', discontinued: 'Descontinuado', package_sizes: 'Tamaños del envase, separados por espacio', warnings: 'Advertencias',
  growth_form: 'Forma de crecimiento', placement: 'Ubicación', light: 'Luz', co2: 'CO₂', growth_rate: 'Crecimiento', rooting: 'Raíz', lifespan_years: 'Vida (años)',
  social: 'Cómo se mantiene', group_min: 'Grupo mínimo', aggression: 'Agresividad hacia', eats: 'Come', nips_fins: 'Muerde aletas', long_fins: 'Aletas largas', invertebrate_type: 'Tipo de invertebrado',
  doses: 'Dosis', purpose: 'Para qué', amount: 'Cantidad', per_volume_l: 'Por cada (L)', interval_days: 'Repetir cada (días)', treatment_days: 'Duración (días)',
  title: 'Título', author: 'Autor', url: 'Enlace', license: 'Licencia', type: 'Tipo', sources: 'Fuentes', source: 'Fuente', specs: 'Datos', facts: 'Datos', ranges: 'Rangos', traits: 'Rasgos',
};
export const VALUE = {
  root_feeder: 'Se alimenta por la raíz', rhizome_exposed: 'Rizoma sin enterrar',
  fish: 'Pez', invertebrate: 'Invertebrado', amphibian: 'Anfibio', reptile: 'Reptil', aquatic_plant: 'Planta acuática', terrestrial_plant: 'Planta terrestre', moss: 'Musgo',
  filter_canister: 'Filtro externo', filter_hang_on: 'Filtro de mochila', filter_internal: 'Filtro interno', filter_sponge: 'Filtro de esponja', heater: 'Calentador', heater_inline: 'Calentador en línea', uv_sterilizer: 'Esterilizador UV', co2: 'CO₂',
  chiller: 'Enfriador', air_pump: 'Aireador', circulation_pump: 'Bomba de circulación', uvb_lamp: 'Lámpara UVB', heat_lamp: 'Foco de calor', heat_mat: 'Manta térmica', mister: 'Nebulizador', fogger: 'Humidificador', fan: 'Ventilador', light: 'Iluminación', thermostat: 'Termostato', timer: 'Temporizador',
  live_food: 'Alimento vivo', spare_part: 'Repuesto', ml: 'Mililitros (ml)', g: 'Gramos (g)', units: 'Unidades', tests: 'Tests',
  animal: 'Animal', plant: 'Planta',
  fertilizer: 'Fertilizante', food: 'Alimento', medication: 'Medicamento', substrate: 'Sustrato', test_kit: 'Test', water_conditioner: 'Acondicionador', other: 'Otro',
  easy: 'Fácil', moderate: 'Media', advanced: 'Avanzada', peaceful: 'Pacífico', semi_aggressive: 'Semiagresivo', aggressive: 'Agresivo',
  aquatic: 'Agua', terrestrial: 'Tierra', freshwater: 'Dulce', brackish: 'Salobre', saltwater: 'Salada',
  stem: 'Tallo', rhizome: 'Rizoma', rosette: 'Roseta', bulb: 'Bulbo', floating: 'Flotante', carpet: 'Tapizante', epiphyte: 'Epífita',
  foreground: 'Delante', midground: 'Medio', background: 'Fondo', surface: 'Superficie', low: 'Baja', medium: 'Media', high: 'Alta',
  not_needed: 'No necesita', recommended: 'Recomendado', required: 'Necesario', slow: 'Lento', fast: 'Rápido',
  group: 'En grupo', pair: 'En pareja', harem: 'En harén', solitary: 'Solo', none: 'Ninguno', conspecifics: 'Los de su especie', other_species: 'Otras especies',
  small_fish: 'Peces pequeños', shrimp: 'Gambas', small_shrimp: 'Gambas enanas', shrimp_young: 'Crías de gamba', snails: 'Caracoles', snail: 'Caracol', crayfish: 'Cangrejo de río', yes: 'Sí', no: 'No',
  standard: 'Normal', new_water: 'Agua nueva', maintenance: 'Mantenimiento', startup: 'Inicio', treatment: 'Tratamiento',
  toxic_to_invertebrates: 'Tóxico para invertebrados', harms_plants: 'Daña plantas', remove_carbon: 'Retirar el carbón', turn_off_uv: 'Apagar el UV', increase_aeration: 'Más aireación', scaleless_fish_caution: 'Cuidado con peces sin escamas',
  website: 'Página web', book: 'Libro', paper: 'Artículo', database: 'Base de datos', manual: 'Manual', label: 'Etiqueta o caja', datasheet: 'Ficha técnica',
  own: 'La tomé yo', cc0: 'CC0', public_domain: 'Dominio público', 'cc_by_4.0': 'CC BY 4.0', 'cc_by_3.0': 'CC BY 3.0', 'cc_by_2.0': 'CC BY 2.0', 'cc_by_sa_4.0': 'CC BY-SA 4.0', 'cc_by_sa_3.0': 'CC BY-SA 3.0', 'cc_by_sa_2.0': 'CC BY-SA 2.0',
};
export const field = (k) => FIELD[k] ?? String(k);
export const value = (v) => VALUE[v] ?? v;
