export const MAX_CSV_STUDENTS=2000
export const MAX_CSV_BYTES=2_000_000
export class CsvImportError extends Error {}
export function lireCsv(text:string){
  const rows:string[][]=[];let row:string[]=[],cell='',quoted=false;
  const delimiter=text.split(/\r?\n/)[0].includes(';')?';':',';
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++}else if(quoted||cell==='')quoted=!quoted;else throw new CsvImportError('Le fichier CSV contient des guillemets invalides.')}
    else if(!quoted&&c===delimiter){row.push(cell.trim());cell=''}
    else if(!quoted&&(c==='\n'||c==='\r')){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell.trim());if(row.some(Boolean))rows.push(row);row=[];cell=''}
    else cell+=c}
  if(quoted)throw new CsvImportError('Le fichier CSV est incomplet : un champ entre guillemets n’est pas fermé.');row.push(cell.trim());if(row.some(Boolean))rows.push(row);
  const header=rows.shift()?.map(x=>x.replace(/^\uFEFF/,'').toLowerCase());
  const hasReference=header?.join(',')==='reference,nom,classe'||header?.join(',')==='matricule,nom,classe';
  const withoutReference=header?.join(',')==='nom,classe';
  if(!hasReference&&!withoutReference)throw new CsvImportError('Colonnes attendues : matricule, nom, classe (ou nom, classe).')
  if(!rows.length)throw new CsvImportError('Le fichier ne contient aucun élève.')
  if(rows.length>MAX_CSV_STUDENTS)throw new CsvImportError('Le fichier contient '+rows.length+' élèves. La limite est de '+MAX_CSV_STUDENTS+' élèves par importation.')
  const invalid=rows.findIndex(r=>r.length!==(hasReference?3:2))
  if(invalid>=0)throw new CsvImportError('Nombre de colonnes incorrect pour l’élève à la ligne '+(invalid+1)+'.')

  return rows.map(r=>hasReference?{reference:r[0],nom:r[1],classe:r[2]}:{reference:'',nom:r[0],classe:r[1]})
}
