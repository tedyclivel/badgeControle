import {useState} from 'react'

export function PortraitInput(){
  const [preview,setPreview]=useState(''),[error,setError]=useState('')
  return <div className="rd-portrait-input"><label>Photographie de référence<input type="file" name="photo" accept="image/jpeg,image/png,image/webp" required onChange={event=>{
    setPreview('');setError('');const file=event.currentTarget.files?.[0];if(!file)return
    if(file.size>10_000_000||!['image/jpeg','image/png','image/webp'].includes(file.type)){setError('Choisissez une photo JPEG, PNG ou WebP de moins de 10 Mo.');event.currentTarget.value='';return}
    const reader=new FileReader();reader.onload=()=>{if(typeof reader.result==='string')setPreview(reader.result)};reader.readAsDataURL(file)
  }}/></label>{error&&<p role="alert">{error}</p>}{preview&&<figure><img src={preview} alt="Aperçu du portrait à enregistrer"/><figcaption>Vérifiez le portrait et l’élève sélectionné avant d’enregistrer.</figcaption></figure>}</div>
}
