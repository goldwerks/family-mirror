(() => {
  'use strict';

  const weather = document.querySelector('#weather-symbol');
  const condition = document.querySelector('#weather-condition');
  if (weather && condition) {
    function updateWeather() {
      const label = condition.textContent.toLowerCase();
      const kind = /thunder|hail/.test(label) ? 'storm' : /snow/.test(label) ? 'snow' :
        /rain|drizzle|showers/.test(label) ? 'rain' : /fog/.test(label) ? 'fog' :
        /clear/.test(label) ? 'sun' : /cloud|overcast/.test(label) ? 'cloud' : 'none';
      if (weather.dataset.fuiWeather !== kind) weather.dataset.fuiWeather = kind;
    }
    new MutationObserver(updateWeather).observe(condition, {childList: true, characterData: true, subtree: true});
    updateWeather();
  }
})();
