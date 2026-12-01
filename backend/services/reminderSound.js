const {getDatabase}=require('../config/database');
const access=require('./access');
const validTrack=n=>Number.isInteger(n)&&n>=1&&n<=5;
async function read(patientId){const u=await getDatabase().collection('users').findOne({_id:patientId},{projection:{reminderSound:1}});return validTrack(u?.reminderSound)?u.reminderSound:1;}
async function settings(req,res,next){try{const p=await access.target(req.user,req.method==='PUT'?req.body.patientId:req.query.patientId);if(req.method==='PUT'){const n=req.body.track;if(!validTrack(n))return res.status(400).json({success:false,message:'Track must be an integer from 1 to 5'});await getDatabase().collection('users').updateOne({_id:p},{$set:{reminderSound:n}});}res.json({success:true,track:await read(p)});}catch(e){next(e)}}
async function deviceSettings(req,res,next){try{res.json({success:true,track:await read(req.device.patientId)});}catch(e){next(e)}}
module.exports={read,settings,deviceSettings};
