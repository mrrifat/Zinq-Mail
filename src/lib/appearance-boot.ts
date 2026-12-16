import { STARLIGHT_PALETTES, themeIdForPalette } from "./themes";

/** Uses the same palette catalogue as the inbox; never applies to marketing pages. */
export const APPEARANCE_BOOT = `(function(){try{
if(!/^\\/(settings|admin|superadmin|calendar|tasks|dmarc|contacts)(\\/|$)/.test(location.pathname))return;
var L=localStorage,id=L.getItem("zinq_theme_id");if(!id)return;
var ids=${JSON.stringify(Object.fromEntries(STARLIGHT_PALETTES.map(({ id }) => [id, [themeIdForPalette(id, false), themeIdForPalette(id, true)]])))};
var pal=L.getItem("zinq_palette");
if(!Object.prototype.hasOwnProperty.call(ids,pal)){pal="copper";for(var k in ids){if(ids[k].indexOf(id)>=0)pal=k;}}
var mode=L.getItem("zinq_appearance_mode");
if(mode!=="light"&&mode!=="dark"&&mode!=="system"){mode=L.getItem("zinq_follow_system_dark")==="true"?"system":(["zinq-dark","nordic","carbon"].indexOf(id)>=0?"dark":"light");}
var dark=mode==="dark"||(mode==="system"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);
var d=document.documentElement;d.setAttribute("data-theme",ids[pal][dark?1:0]);d.setAttribute("data-palette",pal);d.classList.toggle("dark",dark);
}catch(e){}})();`;
