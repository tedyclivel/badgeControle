export function printActivationSheets(cards:HTMLElement[]):boolean{
  if(!cards.length)return false
  const printWindow=window.open('','_blank')
  if(!printWindow)return false
  printWindow.document.title='Passage — Fiches d’activation'
  const style=printWindow.document.createElement('style')
  style.textContent='body{font:16px sans-serif;color:#182b2d}article{break-after:page;padding:24px}article:last-child{break-after:auto}button{display:none}svg{width:176px;height:176px}output{display:block;font-size:32px;letter-spacing:.18em;margin:20px 0}'
  printWindow.document.head.append(style)
  for(const card of cards){
    const copy=card.cloneNode(true) as HTMLElement
    copy.querySelectorAll('button').forEach(button=>button.remove())
    printWindow.document.body.append(copy)
  }
  printWindow.focus();printWindow.print()
  return true
}
