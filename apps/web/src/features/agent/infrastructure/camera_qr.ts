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
  return Boolean(detecteurDisponible())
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

export function demarrerDetectionQr(video: HTMLVideoElement, recevoir: (detection: DetectionQr) => boolean|void): () => void {
  const Constructeur = detecteurDisponible()
  if (!Constructeur) return () => undefined
  const detecteur = new Constructeur({ formats: ['qr_code'] })
  const filtrer=creerFiltrePresentation()
  let actif = true
  let enCours = false
  let identifiant: number | undefined
  const boucle = async () => {
    if (!actif) return
    if (!enCours && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
      enCours = true
      try {
        const [code] = await detecteur.detect(video)
        if(actif)filtrer(code?.rawValue,performance.now(),recevoir)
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
