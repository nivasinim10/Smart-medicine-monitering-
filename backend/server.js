require('dotenv').config();const express=require('express'),cors=require('cors'),helmet=require('helmet');const {connectDatabase,closeDatabase}=require('./config/database');const {init}=require('./services/notify');const {start}=require('./jobs/monitor');const routes=require('./routes');const error=require('./middleware/error');const app=express();app.use(helmet());const allowedOrigins = (process.env.CORS_ORIGIN || 'http://localhost:5173')
  .split(',')
  .map(origin => origin.trim())
  .filter(Boolean);

app.use(cors({
  origin: allowedOrigins
}));app.use(express.json({limit:'12mb'}));app.use('/api/v1',routes);app.use(error);const PORT=Number(process.env.PORT||3000);async function main(){if(!process.env.JWT_SECRET||process.env.JWT_SECRET==='YOUR_RANDOM_JWT_SECRET')throw Error('JWT_SECRET is not configured');await connectDatabase();init();app.listen(PORT,()=>console.log(`Smart Medicine Embedded Backend: http://localhost:${PORT}`));start()}main().catch(e=>{console.error('Startup failed:',e.message);process.exit(1)});process.on('SIGINT',async()=>{await closeDatabase();process.exit(0)});process.on('SIGTERM',async()=>{await closeDatabase();process.exit(0)});
