import {expect,it} from 'vitest'
import type {Donnees} from '../depot'
import {calendarDays} from './calendarDays'

const data:Donnees={
  ecole:{name:'Test',timezone:'Africa/Douala',visual_control_required:true,daily_message_limit:3},messagesEnAttente:0,classes:[],badges:[],passages:[],anomalies:[],syntheses:[],
  eleves:['a','b','c'].map(id=>({id,full_name:id,class_id:id,active:id!=='c',school_reference:null})),
  points:[{id:'p',label:'Portail',type:'ENTRY'}],
  trajets:[
    {id:'a-old',student_id:'a',active:false,valid_from:'2026-11-01',valid_until:null,recorded_from:'2026-11-01T00:00:00Z',recorded_until:'2026-11-29T00:00:00Z'},
    {id:'a-new',student_id:'a',active:true,valid_from:'2026-11-01',valid_until:null,recorded_from:'2026-11-29T00:00:00Z',recorded_until:null},
    {id:'b',student_id:'b',active:true,valid_from:'2026-11-01',valid_until:null,recorded_from:'2026-11-01T00:00:00Z',recorded_until:null},
    {id:'c',student_id:'c',active:true,valid_from:'2026-11-01',valid_until:null,recorded_from:'2026-11-01T00:00:00Z',recorded_until:null}
  ],
  fenetres:['a-old','a-new','b','c'].map(id=>({id,itinerary_id:id,checkpoint_id:'p',starts_at:'07:15:00',ends_at:'07:45:00',position:1,weekdays:[1]})),
  exceptions:[{student_id:'b',day:'2026-11-30',type:'EXCUSED_ABSENCE',reason:null},{student_id:null,day:'2026-11-30',type:'HOLIDAY',reason:null}]
}
it('groupe les mêmes créneaux, exclut les élèves inactifs et respecte le filtre de classe',()=>{
  const all=calendarDays(data,'2026-11-30','week',new Set(['a','b','c']))
  expect(all.days).toHaveLength(7)
  expect(all.hours).toEqual([7])
  expect(all.days[0].windows[0].count).toBe(2)
  expect(all.days[0].exceptions).toBe(2)
  expect(all.days[1].windows).toHaveLength(0)
  const one=calendarDays(data,'2026-11-30','day',new Set(['a']))
  expect(one.days[0].windows[0].count).toBe(1)
  expect(one.days[0].exceptions).toBe(1)
})

it('exclut une ancienne version d itinéraire fermée',()=>{
  const one=calendarDays(data,'2026-11-30','day',new Set(['a']))
  expect(one.days[0].windows).toHaveLength(1)
  expect(one.days[0].windows[0].count).toBe(1)
})
