import jsQR from 'jsqr'
export interface DetectionQr {
  readonly valeur: string
}

interface DetecteurCodeBarres {
  detect(source: ImageBitmapSource): Promise<readonly { readonly rawValue: string }[]>
}

interface ConstructeurDetecteurCodeBarres {
  new (options?: { readonly formats?: readonly string[] }): DetecteurCodeBarres
}

function detecteurDisponible(): ConstructeurDetecteurCodeBarres | undefined {
  return (window as Window & { BarcodeDetector?: ConstructeurDetecteurCodeBarres }).BarcodeDetector
}

export function cameraQrDisponible(): boolean {
  return Boolean(navigator.mediaDevices?.getUserMedia)
}

export function detectionQrDisponible(): boolean {
  return typeof document !== 'undefined'
}

export async function ouvrirCamera(video: HTMLVideoElement): Promise<MediaStream> {
  const flux = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
  video.srcObject = flux
  try {
    await video.play()
    return flux
  } catch (erreur) {
    fermerCamera(flux)
    video.srcObject = null
    throw erreur
  }
}

export function fermerCamera(flux: MediaStream | null): void {
  flux?.getTracks().forEach((piste) => piste.stop())
}

/** Une présentation continue ne doit pas créer une série de doubles scans. */
export function creerFiltrePresentation(){
  let dernier:string|undefined,absentDepuis:number|undefined
  return (valeur:string|undefined,maintenant:number,recevoir:(detection:DetectionQr)=>boolean|void)=>{
    if(!valeur){
      absentDepuis??=maintenant
      if(maintenant-absentDepuis>=500)dernier=undefined
      return
    }
    if(absentDepuis!==undefined&&maintenant-absentDepuis>=500)dernier=undefined
    absentDepuis=undefined
    if(valeur!==dernier&&recevoir({valeur})!==false)dernier=valeur
  }
}

// Décodage logiciel isolé : la même fonction sert au canvas et aux tests de pixels.
export function decoderQrPixels(data:Uint8ClampedArray,width:number,height:number):string|undefined{
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<=0||height<=0||width>1280||height>1280||data.length!==width*height*4)return undefined
  return jsQR(data,width,height,{inversionAttempts:'attemptBoth'})?.data
}

export function demarrerDetectionQr(video: HTMLVideoElement, recevoir: (detection: DetectionQr) => boolean|void): () => void {
  const Constructeur = detecteurDisponible()
  let detecteur:DetecteurCodeBarres|undefined
  try { if(Constructeur)detecteur=new Constructeur({formats:['qr_code']}) } catch { /* secours logiciel */ }
  const canvas=document.createElement('canvas')
  const ctx=canvas.getContext('2d',{willReadFrequently:true})
  let dernierEssai=-Infinity
  const lire=async()=>{
    if(detecteur){try{return (await detecteur.detect(video))[0]?.rawValue}catch{detecteur=undefined}}
    if(!ctx||!video.videoWidth||!video.videoHeight)return undefined
    const ratio=Math.min(1,1280/Math.max(video.videoWidth,video.videoHeight))
    canvas.width=Math.max(1,Math.round(video.videoWidth*ratio))
    canvas.height=Math.max(1,Math.round(video.videoHeight*ratio))
    ctx.drawImage(video,0,0,canvas.width,canvas.height)
    const pixels=ctx.getImageData(0,0,canvas.width,canvas.height)
    return decoderQrPixels(pixels.data,pixels.width,pixels.height)
  }
  const filtrer=creerFiltrePresentation()
  let actif = true
  let enCours = false
  let identifiant: number | undefined
  const boucle = async () => {
    if (!actif) return
    if (!enCours && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA && performance.now()-dernierEssai>=150) {
      enCours = true
      try {
        dernierEssai=performance.now()
        const code = await lire()
        if(actif)filtrer(code,performance.now(),recevoir)
      } catch {
        // Le flux peut être momentanément indisponible : la boucle reprend.
      } finally {
        enCours = false
      }
    }
    if (actif) identifiant = window.requestAnimationFrame(() => void boucle())
  }
  void boucle()
  return () => {
    actif = false
    if (identifiant) window.cancelAnimationFrame(identifiant)
  }
}
