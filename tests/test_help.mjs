// Regression test of actual guide screen builders and annotation targets.
// Minimal DOM adapter: no browser layout, network, or Home Assistant required.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
class Element{
 constructor(tag="root"){this.tagName=tag.toUpperCase();this.children=[];this.attributes={};this.style={};this.dataset={};this.className="";this.value="";this.checked=false;this.isConnected=false;this._text="";this.classList={add:(...x)=>{this.className=[this.className,...x].filter(Boolean).join(" ");}};}
 get textContent(){return this._text+this.children.map(c=>c.textContent).join("");}
 set textContent(t){this._text=String(t);this.replaceChildren();}
 get options(){return this.children;}
 append(...kids){for(const k of kids){if(k.parentElement){const list=k.parentElement.children;list.splice(list.indexOf(k),1);}k.parentElement=this;this.children.push(k);}}
 replaceChildren(...kids){for(const k of this.children)k.parentElement=null;this.children=[];this.append(...kids);}
 before(k){const p=this.parentElement;k.parentElement=p;p.children.splice(p.children.indexOf(this),0,k);}
 setAttribute(k,v){this.attributes[k]=String(v);if(k==="class")this.className=String(v);}
 getAttribute(k){return this.attributes[k]??null;}
 addEventListener(k,fn){this["on"+k]=fn;}
 focus(){}
 attachShadow(){return this.shadowRoot=new Element("shadow");}
 get firstElementChild(){return this.children[0];}
 matches(s){if(s.includes(","))return s.split(",").some(x=>this.matches(x.trim()));const parts=s.trim().split(/\s+/);const m=(e,t)=>{const [tag,...cls]=t.split(".");return (!tag||e.tagName===tag.toUpperCase())&&cls.every(x=>e.className.split(" ").includes(x));};let e=this;if(!m(e,parts.pop()))return false;while(parts.length){const t=parts.pop();e=e.parentElement;while(e&&!m(e,t))e=e.parentElement;if(!e)return false;}return true;}
 querySelectorAll(s){return this.children.flatMap(e=>[...(e.matches(s)?[e]:[]),...e.querySelectorAll(s)]);}
 querySelector(s){return this.querySelectorAll(s)[0]||null;}
 closest(s){return this.matches(s)?this:this.parentElement?.closest(s)||null;}
 cloneNode(deep){const e=new Element(this.tagName);Object.assign(e,{_text:this._text,className:this.className,attributes:{...this.attributes},style:{...this.style},value:this.value,checked:this.checked,open:this.open,hidden:this.hidden,type:this.type,disabled:this.disabled});if(deep)e.append(...this.children.map(c=>c.cloneNode(true)));return e;}
}
const ctx=vm.createContext({HTMLElement:class extends Element{constructor(){super();delete this.value;}},document:{createElement:t=>new Element(t),createElementNS:(ns,t)=>{const e=new Element(t);e.namespaceURI=ns;return e;}},customElements:{get(){return null},define(){}},console,setInterval(){throw Error("Help must not start timers");},clearInterval(){}});
vm.runInContext(fs.readFileSync(new URL("../custom_components/climate_manager/frontend/panel.js",import.meta.url),"utf8")+"\nglobalThis.manual={GUIDE_TOPICS,guideScreen,ClimateManagerPanel,GUIDE_CONFIG};",ctx);
const {GUIDE_TOPICS,guideScreen,ClimateManagerPanel}=ctx.manual;
let failures=0,total=0;
for(const t of GUIDE_TOPICS){try{const {screen,missing}=guideScreen(t);total+=t.marks.length;
 assert.ok(screen.children[0].inert);
 assert.equal(screen.querySelectorAll(".guide-number").length,t.marks.length-missing.length);
 for(const e of screen.querySelectorAll("button,input,select,textarea"))assert.ok(!e.onclick&&!e.onchange&&!e.oninput);
 if(missing.length){console.error(t.id,missing.map(i=>[i,t.marks[i-1].slice(0,2)]));failures++;}
 }catch(e){console.error(t.id,e.stack);failures++;}}
assert.equal(failures,0,"Every guide screen and marker must render");
const p=new ClimateManagerPanel(),parent=new Element();p.illustratedHelp(parent);
const search=parent.querySelector("input");search.value="confirmation tolerance";search.oninput();
assert.ok(parent.textContent.includes("Numbered reference"));
console.log("Help regression passed:",GUIDE_TOPICS.length,"chapters,",total,"numbered annotations; all detached preview controls inert.");
