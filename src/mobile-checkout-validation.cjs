/* Shared with the mobile order API. No catalogue or order mutations here. */
(function (root) {
  const normalize = value => String(value ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
  const fields = ['name', 'phone', 'email', 'settlement', 'address'];
  const placeholder = value => /^(?:test|тест|asdf|qwerty|йцукен|фыва|абвгд|xxx|нет|не знаю|unknown)[\d\s.!-]*$/iu.test(value)
    || /([\p{L}])\1{3,}/iu.test(value);
  const addressChars = /^[\p{L}\p{M}\d\s.,'’«»"()№/:\-]+$/u;

  function validate(values = {}) {
    const v = Object.fromEntries(fields.map(key => [key, normalize(values[key])]));
    const errors = {};
    if (v.name.length < 2 || v.name.length > 80 ||
        !/^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u.test(v.name) || placeholder(v.name)) {
      errors.name = 'Укажите имя буквами, без цифр и посторонних символов.';
    }
    const digits = v.phone.replace(/\D/g, '');
    const russian = /^(?:[78])?[349]\d{9}$/.test(digits);
    const international = /^\+[1-9]/.test(v.phone) && !/^[78]/.test(digits) && digits.length >= 10 && digits.length <= 15;
    const balanced = (v.phone.match(/\(/g) || []).length === (v.phone.match(/\)/g) || []).length;
    if (v.phone.length > 32 || !/^\+?[\d ()-]+$/.test(v.phone) || !balanced ||
        !(russian || international) || /(\d)\1{6,}$/.test(digits)) {
      errors.phone = 'Проверьте телефон: например, +7 999 123-45-67. Буквы и повторяющиеся фиктивные номера не принимаются.';
    }
    if (v.email && (v.email.length > 160 || !/^[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+$/.test(v.email) || /\.\.|^\.|\.@/.test(v.email))) {
      errors.email = 'Проверьте e-mail: например, name@example.ru, или оставьте поле пустым.';
    }
    if (v.settlement.length < 2 || v.settlement.length > 100 || !addressChars.test(v.settlement) ||
        (v.settlement.match(/\p{L}/gu) || []).length < 2 || placeholder(v.settlement) || /https?:|www\./i.test(v.settlement)) {
      errors.settlement = 'Укажите название населённого пункта или выберите его из подсказок.';
    }
    if (v.address.length < 5 || v.address.length > 200 || !addressChars.test(v.address) ||
        (v.address.match(/\p{L}/gu) || []).length < 3 || placeholder(v.address) || /https?:|www\./i.test(v.address) ||
        !/(?:\d|б\s*\/\s*н|без номера)/iu.test(v.address)) {
      errors.address = 'Укажите улицу или СНТ и номер дома/участка. Если номера нет, напишите «без номера».';
    }
    return errors;
  }

  const api = { validate, normalize, fields };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.OnlyFloraCheckoutValidation = api;
})(globalThis);
