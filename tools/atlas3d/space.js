// This file is served only by the local demonstration. Keep the two
// native storage areas isolated from other apps, even when reusing a port.
(() => {
  'use strict';
  if(location.hostname!=='127.0.0.1')throw Error('Local demonstration only');
  const prefix='DEI-atlas3d-demo/';
  for(const name of ['localStorage','sessionStorage']) {
    const native=window[name];
    const keys=()=>Object.keys(native).filter(key=>key.startsWith(prefix));
    Object.defineProperty(window,name,{value:{
      get length() {return keys().length;},
      key(index) {return keys()[index]?.slice(prefix.length)??null;},
      getItem(key) {return native.getItem(prefix+key);},
      setItem(key,value) {native.setItem(prefix+key,value);},
      removeItem(key) {native.removeItem(prefix+key);},
      clear() {for(const key of keys())native.removeItem(key);}
    }});
  }
})();
