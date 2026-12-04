// Only the public half is shared with the publisher. Firestore checks master
// access to the private half through the existing, closed parent document.
export const bootstrapId = "recon-atlas-bootstrap-v1";
const rsa = {name:"RSA-OAEP",hash:"SHA-256"};
const decode = value => Uint8Array.from(atob(value), c => c.charCodeAt(0));
function closed(data) {
  return data?.audience === "selected" && data.channel === "Настройка разведки" &&
    data.visibleTo?.length === 1 && data.visibleTo[0] === null;
}
export async function masterWrappingKey({db,doc,runTransaction,serverTimestamp,state}, check) {
  const uid = state.user.uid;
  const parent = doc(db,"broadcasts",bootstrapId);
  const secret = doc(parent,"comments","wrappingKey");
  const advert = doc(db,"public","reconBootstrapV1");
  // Rules check the parent before allowing a child write.
  await runTransaction(db,async tx => {
    const snapshot = await tx.get(parent);
    check();
    if (snapshot.exists()) {
      if (!closed(snapshot.data())) throw new Error("Неверные настройки доступа к разведке.");
      return;
    }
    tx.set(parent,{authorUid:uid,senderName:"Мастер",channel:"Настройка разведки",text:"Подключение карты",
      imageUrl:"",visibleTo:[null],audience:"selected",status:"Событие",createdAt:serverTimestamp(),updatedAt:serverTimestamp()});
  });
  let generated;
  const saved = await runTransaction(db,async tx => {
    const [envelope,priv,pub] = await Promise.all([tx.get(parent),tx.get(secret),tx.get(advert)]);
    check();
    if (!closed(envelope.data())) throw new Error("Неверные настройки доступа к разведке.");
    if (priv.exists() || pub.exists()) {
      const current = priv.exists() && JSON.parse(priv.data().text);
      if (!current?.jwk || current.kid !== pub.data()?.kid) throw new Error("Нарушена связь карты с игрой.");
      return current;
    }
    if (!generated) {
      const pair = await crypto.subtle.generateKey({...rsa,modulusLength:3072,publicExponent:new Uint8Array([1,0,1])},true,["encrypt","decrypt"]);
      const bytes = new Uint8Array(await crypto.subtle.exportKey("spki",pair.publicKey));
      const hash = new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
      const kid = Array.from(hash,n=>n.toString(16).padStart(2,"0")).join("");
      generated = {public:{kid,spki:btoa(String.fromCharCode(...bytes))},secret:{kid,jwk:await crypto.subtle.exportKey("jwk",pair.privateKey)}};
    }
    check();
    tx.set(secret,{authorUid:uid,displayName:"Мастер",text:JSON.stringify(generated.secret),createdAt:serverTimestamp()});
    tx.set(advert,generated.public);
    return generated.secret;
  });
  check();
  return {kid:saved.kid,key:await crypto.subtle.importKey("jwk",saved.jwk,rsa,false,["decrypt"])};
}

export async function readAtlas(holder,signal) {
  const url = new URL("./assets/recon/bootstrap-v1.json",import.meta.url);
  // Bypass a CDN's cached 404 when the publisher first supplies the atlas.
  url.searchParams.set("edition",holder.kid+"-"+Math.floor(Date.now()/15000));
  const response = await fetch(url,{cache:"no-store",signal,credentials:"omit",redirect:"error"});
  if (response.status === 404) return null;
  if (!response.ok) throw new Error("Не удалось загрузить разведданные.");
  const box = await response.json();
  if (box.v !== 1 || box.kid !== holder.kid) throw new Error("Пакет разведки не соответствует этой игре.");
  const raw = await crypto.subtle.decrypt(rsa,holder.key,decode(box.wrapped));
  const aes = await crypto.subtle.importKey("raw",raw,"AES-GCM",false,["decrypt"]);
  const bytes = await crypto.subtle.decrypt({name:"AES-GCM",iv:decode(box.iv)},aes,decode(box.cipher));
  return JSON.parse(new TextDecoder().decode(bytes));
}
