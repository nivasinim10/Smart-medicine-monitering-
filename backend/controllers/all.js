//all.js
const {getDatabase}=require('../config/database');const auth=require('../services/auth'),access=require('../services/access'),dose=require('../services/dose'),dev=require('../services/device'),dash=require('../services/dashboard'),notify=require('../services/notify');const {ROLES,SLOTS,oid,valid,safe}=require('../utils/core');
const bad=(m,c=400)=>Object.assign(Error(m),{statusCode:c});
async function register(req,res,next){try{res.status(201).json({success:true,...await auth.register(req.body)})}catch(e){next(e)}}
async function login(req,res,next){try{res.json({success:true,...await auth.login(req.body)})}catch(e){next(e)}}
async function changePassword(req,res,next){try{res.json(await auth.changePassword(req.user,req.body.currentPassword,req.body.newPassword))}catch(e){next(e)}}
function me(req,res){res.json({success:true,user:safe(req.user)})}
async function patients(req,res,next){try{if(req.method==='POST'){const p=await auth.createPatient(req.body,req.user._id);return res.status(201).json({success:true,patient:p})}const links=await getDatabase().collection('caregiver_patient_links').find({caregiverId:req.user._id}).toArray(),ids=links.map(x=>x.patientId),ps=await getDatabase().collection('users').find({_id:{$in:ids},role:ROLES.PATIENT},{projection:{passwordHash:0,fcmTokens:0}}).sort({name:1}).toArray();res.json({success:true,patients:ps})}catch(e){next(e)}}
async function medication(req,res,next){try{if(req.method==='POST'){if(req.user.role!==ROLES.CAREGIVER)throw bad('Only caregivers can manage medications',403);const p=await access.target(req.user,req.body.patientId);if(!SLOTS.includes(req.body.slot))throw bad('Invalid slot');const db=getDatabase();if(await db.collection('medications').findOne({patientId:p,slot:req.body.slot,active:true}))throw bad('An active medication already uses this slot',409);const m={patientId:p,name:req.body.name,dosage:req.body.dosage||'',instructions:req.body.instructions||'',slot:req.body.slot,stockQuantity:Number(req.body.stockQuantity??0),unitsPerDose:Number(req.body.unitsPerDose??1),refillThreshold:Number(req.body.refillThreshold??3),lowStockAlertSent:false,active:true,createdAt:new Date(),updatedAt:new Date()};if(![m.stockQuantity,m.unitsPerDose,m.refillThreshold].every(Number.isSafeInteger)||m.stockQuantity<0||m.unitsPerDose<1||m.refillThreshold<0)throw bad('Stock, units per dose and refill threshold must be valid whole numbers');const r=await db.collection('medications').insertOne(m);m._id=r.insertedId;if(m.stockQuantity<=m.refillThreshold){await notify.patientAndCaregivers(p,'LOW_STOCK',`${m.name} has to be refilled. Only ${m.stockQuantity} tablet(s) remaining.`,{medicationId:m._id.toString(),remaining:m.stockQuantity});await db.collection('medications').updateOne({_id:m._id},{$set:{lowStockAlertSent:true}});m.lowStockAlertSent=true}return res.status(201).json({success:true,medication:m})}const id=req.params.id;if(id){const m=await getDatabase().collection('medications').findOne({_id:oid(id)});if(!m)return res.status(404).json({success:false,message:'Medication not found'});await access.patient(req.user,m.patientId);if(req.method==='GET')return res.json({success:true,medication:m});if(req.user.role!==ROLES.CAREGIVER)throw bad('Only caregivers can modify medications',403);if(req.method==='DELETE'){
 const db=getDatabase(),now=new Date();
 // Retain medication metadata and dose history for audit, but retire the medication.
 await db.collection('medications').updateOne({_id:m._id,patientId:m.patientId},{$set:{active:false,updatedAt:now}});
 const linked=await db.collection('schedules').find({patientId:m.patientId,medicationId:m._id}).project({_id:1}).toArray();
 const ids=linked.map(s=>s._id);
 if(ids.length){
  // Retire linked schedules so they no longer appear or trigger future reminders.
  await db.collection('schedules').deleteMany({_id:{$in:ids},patientId:m.patientId,medicationId:m._id});
  // Cancel unacknowledged events for this medication. Keep their audit records.
  await db.collection('dose_events').updateMany({patientId:m.patientId,scheduleId:{$in:ids},status:{$in:['UPCOMING','DELAYED','MISSED']}},{$set:{status:'CANCELLED',cancelledAt:now,updatedAt:now}});
 }
 return res.json({success:true,message:'Medication and linked schedules removed',removedSchedules:ids.length});
}const set={};for(const k of ['name','dosage','instructions','slot'])if(req.body[k]!==undefined)set[k]=req.body[k];set.updatedAt=new Date();const u=await getDatabase().collection('medications').findOneAndUpdate({_id:m._id},{$set:set},{returnDocument:'after'});return res.json({success:true,medication:u})}const p=await access.target(req.user,req.query.patientId),ms=await getDatabase().collection('medications').find({patientId:p,active:true}).toArray();res.json({success:true,medications:ms})}catch(e){next(e)}}
async function stock(req,res,next){try{const db=getDatabase(),m=await db.collection('medications').findOne({_id:oid(req.params.id)});if(!m)return res.status(404).json({success:false,message:'Medication not found'});await access.patient(req.user,m.patientId);const quantity=Number(req.body.quantity),threshold=Number(req.body.refillThreshold??m.refillThreshold??3),units=Number(req.body.unitsPerDose??m.unitsPerDose??1);if(!Number.isSafeInteger(quantity)||quantity<0||!Number.isSafeInteger(threshold)||threshold<0||!Number.isSafeInteger(units)||units<1)throw bad('Enter valid stock values');const u=await db.collection('medications').findOneAndUpdate({_id:m._id},{$set:{stockQuantity:quantity,refillThreshold:threshold,unitsPerDose:units,lowStockAlertSent:false,updatedAt:new Date()}},{returnDocument:'after'});return res.json({success:true,medication:u?.value||u})}catch(e){next(e)}}
async function appUndoTaken(req,res,next){try{
 if(req.user.role!=='CAREGIVER')throw bad('Only caregivers can undo Taken',403);
 const db=getDatabase(),existing=await db.collection('dose_events').findOne({_id:oid(req.params.id)});
 if(!existing)return res.status(404).json({success:false,message:'Dose event not found'});
 await access.patient(req.user,existing.patientId);
 const event=await dose.undoCaregiverTaken(existing.patientId,req.params.id);
 res.json({success:true,event});
}catch(e){next(e)}}
async function appAcknowledge(req,res,next){try{if(req.user.role!=='CAREGIVER')throw bad('Only caregivers can mark doses as taken',403);const db=getDatabase(),existing=await db.collection('dose_events').findOne({_id:oid(req.params.id)});if(!existing)return res.status(404).json({success:false,message:'Dose event not found'});await access.patient(req.user,existing.patientId);const event=await dose.acknowledge({patientId:existing.patientId,eventId:req.params.id,source:req.user.role==='CAREGIVER'?'APP_CAREGIVER':'APP_PATIENT'});res.json({success:true,event})}catch(e){next(e)}}
async function prescriptionFile(req,res,next){try{const db=getDatabase(),doc=await db.collection('prescriptions').findOne({_id:oid(req.params.id)});if(!doc)return res.status(404).json({success:false,message:'Prescription not found'});await access.patient(req.user,doc.patientId);const path=require('path');res.type(doc.mimeType);res.sendFile(path.join(__dirname,'..','uploads','prescriptions',doc.filename))}catch(e){next(e)}}
async function prescriptions(req,res,next){try{const db=getDatabase();if(req.method==='POST'){const p=await access.target(req.user,req.body.patientId);if(!req.body.fileBase64||!['application/pdf','image/jpeg','image/png'].includes(req.body.mimeType))throw bad('Upload a PDF, JPG or PNG prescription');const raw=Buffer.from(req.body.fileBase64,'base64');if(!raw.length||raw.length>8*1024*1024)throw bad('Prescription must be smaller than 8 MB');const pdf=raw.subarray(0,5).toString()==='%PDF-',png=raw.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])),jpg=raw[0]===255&&raw[1]===216&&raw[2]===255;if(!((req.body.mimeType==='application/pdf'&&pdf)||(req.body.mimeType==='image/png'&&png)||(req.body.mimeType==='image/jpeg'&&jpg)))throw bad('File contents do not match the selected PDF/JPG/PNG type');const filename=Date.now()+'-'+require('crypto').randomBytes(10).toString('hex')+(req.body.mimeType==='application/pdf'?'.pdf':req.body.mimeType==='image/png'?'.png':'.jpg');const fs=require('fs'),path=require('path');fs.mkdirSync(path.join(__dirname,'..','uploads','prescriptions'),{recursive:true});fs.writeFileSync(path.join(__dirname,'..','uploads','prescriptions',filename),raw,{flag:'wx'});const doc={patientId:p,filename,originalName:String(req.body.originalName||'prescription').slice(0,180),mimeType:req.body.mimeType,size:raw.length,uploadedBy:req.user._id,createdAt:new Date()};const r=await db.collection('prescriptions').insertOne(doc);return res.status(201).json({success:true,prescription:{...doc,_id:r.insertedId}})}const p=await access.target(req.user,req.query.patientId);const docs=await db.collection('prescriptions').find({patientId:p},{projection:{}}).sort({createdAt:-1}).toArray();res.json({success:true,prescriptions:docs})}catch(e){next(e)}}
async function schedule(req,res,next){try{const db=getDatabase();if(req.method==='POST'){if(req.user.role!==ROLES.CAREGIVER)throw bad('Only caregivers can manage schedules',403);const p=await access.target(req.user,req.body.patientId);if(!SLOTS.includes(req.body.slot)||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(req.body.time))throw bad('Invalid slot or time');const med=await db.collection('medications').findOne({_id:oid(req.body.medicationId),patientId:p,active:true});if(!med)throw bad('Medication not found',404);if(med.slot!==req.body.slot)throw bad('Medication and schedule slots must match');if(await db.collection('schedules').findOne({patientId:p,slot:req.body.slot,enabled:true}))throw bad('An active schedule already exists for this slot',409);const s={patientId:p,medicationId:med._id,slot:req.body.slot,frequency:'DAILY',time:req.body.time,missedAfterMinutes:Number.isInteger(req.body.missedAfterMinutes)?req.body.missedAfterMinutes:Number(process.env.DEFAULT_MISSED_AFTER_MINUTES||10),enabled:true,createdAt:new Date(),updatedAt:new Date()};const r=await db.collection('schedules').insertOne(s);s._id=r.insertedId;return res.status(201).json({success:true,schedule:s})}const id=req.params.id;if(id){const s=await db.collection('schedules').findOne({_id:oid(id)});if(!s)return res.status(404).json({success:false,message:'Schedule not found'});await access.patient(req.user,s.patientId);if(req.method==='GET')return res.json({success:true,schedule:s});if(req.user.role!==ROLES.CAREGIVER)throw bad('Only caregivers can modify schedules',403);const set={updatedAt:new Date()};for(const k of ['slot','time','enabled','missedAfterMinutes'])if(req.body[k]!==undefined)set[k]=req.body[k];if(req.body.medicationId)set.medicationId=oid(req.body.medicationId);const u=await db.collection('schedules').findOneAndUpdate({_id:s._id},{$set:set},{returnDocument:'after'});return res.json({success:true,schedule:u})}const p=await access.target(req.user,req.query.patientId),ss=await db.collection('schedules').find({patientId:p}).toArray();
 const activeMeds=await db.collection('medications').find({patientId:p,active:true}).project({_id:1}).toArray();
 const ids=new Set(activeMeds.map(m=>String(m._id)));
 res.json({success:true,schedules:ss.filter(s=>ids.has(String(s.medicationId)))})}catch(e){next(e)}}
async function dashboard(req,res,next){try{const p=await access.target(req.user,req.query.patientId);res.json({success:true,dashboard:await dash.today(p)})}catch(e){next(e)}}
async function device(req,res,next){
  try{
    const db=getDatabase();

    // Register a new device
    if(req.method==='POST'&&!req.params.deviceId){
      if(req.user.role!==ROLES.CAREGIVER)
        throw bad('Only caregivers can register devices',403);

      const p=await access.patient(
        req.user,req.body.patientId
      );

      return res.status(201).json({
        success:true,
        ...await dev.register(
          req.body.deviceId,p,req.body.name
        ),
        warning:'Save deviceKey now.'
      });
    }

    // Delete a registered device
    if(req.method==='DELETE'){
      if(req.user.role!==ROLES.CAREGIVER)
        throw bad('Only caregivers can delete devices',403);

      const device=await db.collection('devices').findOne({
        deviceId:req.params.deviceId
      });

      if(!device)
        throw bad('Device not found',404);

      await access.patient(req.user,device.patientId);

      const result=await db.collection('devices').deleteOne({
        _id:device._id,
        patientId:device.patientId
      });

      if(!result.deletedCount)
        throw bad('Device not found',404);

      return res.json({
        success:true,
        message:'Device deleted successfully'
      });
    }

    // Rotate device key
    if(req.path.endsWith('/rotate-key')){
      if(req.user.role!==ROLES.CAREGIVER)
        throw bad('Only caregivers can rotate keys',403);

      const d=await db.collection('devices').findOne({
        deviceId:req.params.deviceId
      });

      if(!d)
        return res.status(404).json({
          success:false,
          message:'Device not found'
        });

      await access.patient(req.user,d.patientId);

      return res.json({
        success:true,
        ...await dev.rotate(d.deviceId)
      });
    }

    // Device heartbeat
    if(req.path.endsWith('/heartbeat'))
      return res.json({
        success:true,
        device:await dev.heartbeat(req.device,req.body)
      });

    // List registered devices
    const p=await access.target(
      req.user,req.query.patientId
    );

    const ds=await db.collection('devices').find(
      {patientId:p},
      {projection:{deviceKeyHash:0}}
    ).toArray();

    res.json({
      success:true,
      devices:ds
    });

  }catch(e){
    next(e);
  }
}
async function deviceDoseState(req, res, next) {
  try {
    await dose.ensure(req.device.patientId);

    const today = require('../utils/core').dateKey();

    // Return every active dose event for today, ordered by scheduled time.
    const events = await getDatabase()
      .collection('dose_events')
      .find({
        patientId: req.device.patientId,
        scheduledDateKey: today,
        status: { $in: ['UPCOMING', 'DELAYED', 'MISSED'] }
      })
      .sort({ scheduledTime: 1 })
      .toArray();

    const reminderSound = await require('../services/reminderSound')
      .read(req.device.patientId);

    res.json({
      success: true,
      reminderSound,
      events: events.map(event => ({
        eventId: event._id.toString(),
        slot: event.slot,
        status: event.status,
        medicationName: event.medicationName || 'Medicine',
        scheduledTime: event.scheduledTime,
        secondReminderDue: !!event.reminder2SentAt,
        missedAt: event.missedAt || null
      }))
    });
  } catch (e) {
    next(e);
  }
}
async function deviceDose(req,res,next){try{if(!SLOTS.includes(req.body.slot))throw bad('Invalid slot');const e=await dose.taken(req.device,req.body.slot,req.body.timestamp);if(!e)return res.status(404).json({success:false,message:'No matching scheduled dose found'});res.json({success:true,event:e})}catch(e){next(e)}}
async function history(req,res,next){try{const p=await access.target(req.user,req.query.patientId),q={patientId:p};if(req.query.from||req.query.to){q.scheduledTime={};if(req.query.from)q.scheduledTime.$gte=new Date(req.query.from);if(req.query.to)q.scheduledTime.$lte=new Date(req.query.to)}const es=await getDatabase().collection('dose_events').find(q).sort({scheduledTime:-1}).limit(500).toArray();res.json({success:true,events:es})}catch(e){next(e)}}
async function notifications(req,res,next){try{if(req.method==='GET')return res.json({success:true,notifications:await notify.list(req.user._id,req.query.unreadOnly==='true')});if(req.path.endsWith('/read')){const ok=await notify.read(req.user._id,req.params.id);return res.status(ok?200:404).json({success:ok,message:ok?'Notification marked as read':'Notification not found'})}await notify.fcm(req.user._id,req.body.token,req.body.platform);res.json({success:true,message:'FCM token saved'})}catch(e){next(e)}}
module.exports={register,login,me,changePassword,patients,medication,stock,appAcknowledge,appUndoTaken,prescriptions,prescriptionFile,schedule,dashboard,device,deviceDose,deviceDoseState,history,notifications};
