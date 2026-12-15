'use strict';

const gradeRounding = Object.freeze({
  key: 'grades:rounding-threshold',
  defaultThreshold: 0.5,
  validThreshold(value) {
    return Number.isFinite(value) && value >= 0 && value <= 1;
  }
});
