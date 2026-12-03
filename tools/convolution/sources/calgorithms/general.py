'''
This notebook contains general function for the data validation for Mastcam-Z.
An environment variable must be set in order to find the reference data required
for the companding tables.  On Linux/Mac, this can be done by adding a variable to
your ~/.bashrc or ~/.bash_profile file or on Windows by using the Environment
Variable Editor or SET command.

This module includes the following:
    RunningStats
    interp_command
    linear_ols_fit
    linear_wls_fit
    linear_gls_fit
    reduce_data
    parse_eqm
    parse_msss
    create_pixel_maps
    
Created On: Long Ago
Created By: Paul Corlies
    
Last Edited On: December 12th, 2018
Last Edited By: Paul Corlies

Updates:
    
    December 12th: 
        
        - Updated the decompanding function to return data rather than
        the interpolation function.  Can now (de)compand.
                     
        - Included function parse_mss to parse the MSSS FM data.
                   
        - Renamed parse_data to parse_eqm.  Likely a combination of the
        MSSS (for new keys) and EQM (for prefixes/notes) parsers will
        be needed for FM calibration.
                     
    
    January 9th:
        
        - Included flag to see if a flat field for the provided filter and
        zoom has been generated.  If so, apply flat field correction to the data.
    

'''

import os
import glob
import cv2
import numpy as np
from PIL import Image
from ast import literal_eval

datapath  = os.getenv('CALDATAPATH')

class RunningStats:
    '''
    Class to compute running statistics implemented from the Welford algorithm
    https://www.johndcook.com/blog/standard_deviation/
    '''

    def __init__(self,shape):
        
        #Initial counter and arrays to store the running average and 
        #standard deviations.
        #m - mean; v - variance
        self.counter = 0
        self.old_m = np.zeros(shape)
        self.new_m = np.zeros(shape)
        self.old_v = np.zeros(shape)
        self.new_v = np.zeros(shape)
        self.shape = shape #Shape provided to allow for flexible data input


    def push(self, image):

        #If adding data, increment counter
        self.counter += 1 

        if self.counter == 1: #If first data push, simply update with provided data
            self.old_m = self.new_m = image

        else: #If additional push, iterate the average and standard deviation
            self.new_v = self.old_m + (image - self.old_m) / self.n
            self.new_v = self.old_v + (image - self.old_m) * (image - self.new_m)

            self.old_m = self.new_m
            self.old_v = self.new_v

    def mean(self):
        #Check if data, if not return zeros
        return self.new_m if self.counter else np.zeros(self.shape)

    def var(self):
        #Check if more than one entry to determine variance
        #If not, return zeros
        return self.new_v / (self.counter - 1) if self.counter > 1 else np.zeros(self.shape)

    def std(self):
        #Return standard deviation
        return np.sqrt(self.var())
        

def companding(data,num,decompand=True,dcoffset=0):
    '''
    Script to return an interpolation of the companding table of the provided
    number and return the (de)companded data.  11-bit to 8-bit data (or vice versa) 
    is assumed, since these are how the companding tables are defined.
    
    Input:
        
        data - the input data to (de)compand
        
        num - the companding table number of interest [0,32]
        
        decompand - boolean flag.  If True, data will be decompanded, if False,
                    data will be companded
                   
        dcoffset - offset to either be added to the data after decompanding or
                   subtracted from the data before companding.
        
    Output:
        
        new_data - the (dec)companded data
    '''
    
    import os
    from scipy.interpolate import interp1d
        
    try:
        compand_file = os.path.join(datapath,'compand/','DECOMPAND%i.TXT'%num)
        compand_data = np.loadtxt(compand_file,skiprows=11)
        
        if decompand:
            compand_interp = interp1d(compand_data[:,0],compand_data[:,1])
            new_data = compand_interp(data)+dcoffset
            
        else:
            #We put a bounds error for flat corrected images, which may cause values to fall out of
            #range of the decompanding table
            compand_interp = interp1d(compand_data[:,1],compand_data[:,0],bounds_error=False,fill_value=0)
            new_data = compand_interp(data-dcoffset)
        
        return new_data
 
    except:
        
        print('Error (de)companding.  Returning original data.')
        return data


   
def reduce_data(data,scale=0,load_data=False):
    '''
    Script to find identical frames in the provided data object and to store the
    average data and corresponding information.  An additional key is added to
    the data object to store the results.  Addtional keys added to data include:
        
        data['reduced'] - key to access the reduced directory
        data['reduced']['avg'] - the averaged data
        data['reduced']['std'] - the standard deviation of the frames
        data['reduced']['files'] - the file names that go into the average
    
    Inputs:
        
        data - dictionary created from the parse_data function
        
        scale - flag to scale each frame before averaging.  Frames are scaled to
        match the whole frame average of the first image in the sequence
        
        load_data - taken as the same value used to create the data object.  If
        True the averaged data and standard deviation frames will be stored
        
    Outputs:
        
        data is updated in-place in memory and so although there is no explicit
        return, the data dictionary will include the additional information.
        
    '''
    
    #Frames are matched based on the following keys.  It could not be a blind
    #match based off the header information, because keys like the spclk would
    #always be different.  If all the following keys match, the frames are 
    #determined to be identical
    keys = ['filter','note','focus','exposure','mech[2]','autoexposure','autofocus','sx','sy','initsize']
    uniq_hdrs=[dict(s) for s in set(frozenset([(key,hdr[key]) for key in keys]) for hdr in data['hdr'])]
    
    #Storing the list of initial data keys before adding the reduced keys
    init_keys = list(data.keys())
    
    #Create keys for the reduced frames
    data['reduced'] = {}
    data['reduced']['files'] = [] #Stores an array of the filenames that are averaged
    for key in init_keys: data['reduced'][key] = []
    
    #If loading data, create keys to store it
    if load_data:
        data['reduced']['avg'] = []
        data['reduced']['std'] = []

    #Loop through for each header
    for uniq_hdr in uniq_hdrs:
        
        #Find all the indices of the matched frames
        inds = [i for i,hdr in enumerate(data['hdr']) if uniq_hdr == {key:hdr[key] for key in keys}]
        
        #If only one frame continue
        if len(inds)==1:
            continue
        
        #Load the data using a running average, this will help with memory
        if load_data:
            
            #We use the first frame for reference, if scaling
            ref_data = np.asarray(Image.open(data['fname'][inds[0]]))
            
            #Create the object to store the running average
            rs = RunningStats(np.shape(ref_data))
            
            #Get the average value of the reference frame, for normalizing
            ref = np.average(ref_data)
            
            #Load the data, and scale if needed
            for ind in inds:
                temp_data = np.asarray(Image.open(data['fname'][ind]))
                if scale:
                    norm = ref/np.average(temp_data)
                    rs.push(temp_data*norm)           
                else:
                    rs.push(temp_data) 
                    
            #Save the result                       
            data['reduced']['avg'].append(rs.mean())
            data['reduced']['std'].append(rs.std())
        
        #Save the filenames    
        data['reduced']['files'].append(data['fname'][inds])
        
        #Also store all the additional information from the main data
        for key in init_keys: data['reduced'][key].append(data[key][inds[0]])
        
        
    #Now convert to arrays
    for key in data['reduced'].keys(): data['reduced'][key]=np.asarray(data['reduced'][key])

def parse_eqm(direc,prefix='*',parts=None,inds=None,load_data=True,
                avg_data=False,scale_avg=False):    
    '''
    Script to load the requested data from the provided directory.  As we expect
    all the data to be stored in the /incoming directory, no subdirectories are
    searched, though this could be easily included. Standard keys are returned 
    for all inputs, non standard keys depend on the provided prefix.
    
    N.B. This function ONLY works on the data named with the ############
    calibration prefix format.  For a blind search a prefix='*' will return all
    data in the directory, without the non-standard keys.  
    
    N.B. Further, this keys  applied here only work on slightly modified data in 
    certain cases (i.e. updating part numbers for spectral throughput or flux 
    validation).  The data is still the same, but the formats have been 
    standardized to match the expected prefixes during calibration.
    
    
    Inputs:
        
        direc - directory where the data is stored
        
        prefix - a character string that each file must begin with
        
        parts - a list of the requested part numbers (must be numbers, not strings)
        
        inds - a list of the requested indices for each part number.  Must have
        the same length as parts, and parts must be passed to allow for inds. A
        '*' string can be used to return all indices.  A list of order pairs 
        (start and end index) may also be passed for non-continuous selections.
        
        load_data - flag of whether or not to load data into dictionary
        
        avg_data - flag whether to average identical frames of the data
        
        scale_avg - flag to scale the identical frames to a constant value before
        averaging.  See reduce_data function above.

    Outputs:
        data: Dictionary containing the \image data.
            Standard keys include:
                fname: [1 x n] array of file names 
                prefix: [1 x n] array of prefix strings
                part: [1 x n] array of part numbers 
                ind: [1 x n] array of index numbers 
                image: [n x l x s] array of image data (l = number lines, s = number samples)
                camera: [1 x n] array of camera identifier ('E','R','L')
                hdr: [1 x n] array of header information for each file
                exposure: [1 x n] array of commanded exposure times
                filter: [1 x n] array of filter numbers 
                zoom: [1 x n] array of zoom positions in motor counts
                focus: [1 x n] array of focus positions in motor counts
                autofocus: [1 x n] array of autofocus strings; =='0' if not auto, ~='0' if auto
                autoexposure: [1 x n] array of autoexposure strings; =='0' if not auto, ~='0' if auto
                companding: [1 x n] array of companding values; 255==uncompanded, values in range [0,32]
                window: [1 x n] boolean array - 0 if window off, 1 if window on
                sx: [1 x n] array of subframe offset x positions
                sy: [1 x n] array of subframe offset y positions                
                
            Nonstandard keys include:
                flux: [1 x n] array of integrating sphere flux values
                wavelength: [1 xn] array of monochromator wavelengths
                target: [1 x n] array of target descriptions
                position: [1 x n] array of either fiber location or (el,az) tuples
                grating: [1 x n] array of the grating position
                temp:[1 x n] array of the grating position
                band:[1 x n] boolean array - 0 if out of band, 1 if in band                
            
            Reduced keys include:
                reduced: key to include the additional reduced directory
                reduced['avg']: the averaged data
                reduced['std']: the standard deviation of the frames
                reduced['files']: the file names that go into the average
    
    '''
    
    #Check if prrovided directory exists
    if not os.path.isdir(direc):
        print('Directory does not exist.')
        return
    
    #Initiate the standard data dictionary
    data = {}
    data['exposure'] = []
    data['fname'] = []
    data['part'] = []
    data['ind'] = []
    data['filter'] = []
    data['camera'] = []
    data['hdr'] = []
    data['zoom'] = []
    data['focus'] = []
    data['prefix'] = []
    data['sx'] = []
    data['sy'] = []
    data['autoexposure'] = []
    data['autofocus'] = []
    data['companding'] = []
    data['window'] = []
    
    if load_data:
        data['image'] = []
    
    
    #Initiliaze the non-standard keys - each test has a unique key type
    #Procedure number comes from the prefix provided
    proc_num = 0 if prefix=='*' else int(prefix[1])
    if proc_num==1: data['flux'] = []
    elif proc_num==2: data['flux'] = []
    elif proc_num==3: data['grating'],data['wavelength'],data['band'] = [],[],[]
    elif proc_num==4: data['temp'] = []
    elif proc_num==5: pass #Test 451/452 have been removed
    elif proc_num==6: data['target'],data['position'] = [],[]
    elif proc_num==7: data['target'],data['position'] = [],[]
    elif proc_num==8: data['position'] = []
    elif proc_num==9: data['target'] = []
    
    
    #First we will find the filenames based off the provided inputs
    #If no specifics provided - load all files
    if (parts==None)&(inds==None):
        filenames = glob.glob(os.path.join(direc,prefix+'*.png'))
        #Remove all 00 part numbers - they are test images
        bad_ind = []
        [bad_ind.append(i) for i,f in enumerate(filenames) if '00_' in f]
        filenames = np.delete(filenames,bad_ind)
    #If indices provided without part numbers
    elif (parts==None)&(inds!=None):
        print('Part # must be given to provide specific indices')
        return
    #If part numbers provided without indices
    elif (parts!=None)&(inds==None):
        filenames = []
        for part in parts:
            frmt = prefix+'%02i_*.png'%part
            filenames.extend(glob.glob(os.path.join(direc,frmt)))
    #If specific part numbers and indices provided
    elif (parts!=None)&(inds!=None):
        filenames = []
        if len(parts)!=len(inds):
            print('Indices must be provided for each part #.')
            return
        else:
            for part,ind in zip(parts,inds):
                if ind is '*':
                    frmt = prefix+'%02i_*.png'%part
                    filenames.extend(glob.glob(os.path.join(direc,frmt)))
                else:
                    frmt = prefix+'%02i_%04i.png'
                    #First test if ordered pairs were provided
                    try:
                        for (start,end) in ind:
                            for i in range(start,end):
                                f = os.path.join(direc,frmt%(part,i))
                                if os.path.isfile(f):
                                    filenames.append(f)
                    #Otherwise only singular indices have been provides
                    except:
                        for i in ind:
                            f = os.path.join(direc,frmt%(part,i))
                            if os.path.isfile(f):
                                filenames.append(f)
        

    #Now loop through each file and load the corresponding data and parse the file name
    for filename in sorted(filenames):

        #If we're on a windows machine fix the \\
        filename = filename.replace('\\','/')
        
        #Load the associated hdr file
        hdr = Image.open(filename).info        
        
        #Next we can go through header information for the necessary data
        #First the filename, prefix, part #, index, and header
        data['fname'].append(filename)
        
        try:
            data['prefix'].append(filename.split('/')[-1].split('_')[0][:-2])
            data['part'].append(int(filename.split('/')[-1].split('_')[0][-2:]))
            data['ind'].append(int(filename.split('/')[-1].split('_')[1][:-4]))
        except:
            data['prefix'].append('N/A')
            data['part'].append('N/A')
            data['ind'].append('N/A')
            
        data['hdr'].append(hdr)
        
        
        #Next the camera (this can be updated later if there is a unique
        #identifier in the header
        data['camera'].append(filename.split('/')[-1][7])
        
        #Next the filter
        data['filter'].append(float(hdr['filter']))

        #Next the integration time (in units of ms)
        data['exposure'].append(float(hdr['exposure']))
        
        #Next the zoom
        data['zoom'].append(float(hdr['mech[2]']))
        
        #Next the focus
        data['focus'].append(float(hdr['focus']))
        
        #Next the offsets
        data['sx'].append(int(hdr['sx']))
        data['sy'].append(int(hdr['sy']))
        
        #Next the auto exposure
        data['autoexposure'].append(hdr['autoexposure'])
        
        #Next the auto focus
        data['autofocus'].append(hdr['autofocus'])
        
        #Next the companding value
        data['companding'].append(int(hdr['compression[1]']))
        
        #Next the window
        if 'TAMB' not in prefix:
            data['window'].append(1) #Temperature tests will always have a window
        else:
            if 'WINDOW' in hdr['note']: #Window is included in the note for ambient
                data['window'].append(1)
            else:
                data['window'].append(0)
        
        #Finally, load the data
        #We decompand immediately
        if load_data:
            #Full resolution
            if int(hdr['compression[1]'])==255:
                data['image'].append(np.asarray(Image.open(filename)))
            #If companded, attempt decompanding
            else:
                uncompanded_data = np.asarray(Image.open(filename))
                data['image'].append(companding(uncompanded_data,int(hdr['compression[1]']),
                                                dcoffset=float(hdr['dcoffset'])))
            
        #Now the non-standard keys:
        if proc_num==0: pass
        if proc_num==1: 
            try:
                data['flux'].append(float(hdr['note'].split('=')[1].strip()))
            except:
                data['flux'].append(np.nan)
        elif proc_num==2: 
            try:
                data['flux'].append(float(hdr['note'].split('=')[1].strip()))
            except:
                data['flux'].append(np.nan)
        elif proc_num==3:
            
            #First we find if we are in band or out of band
            part = filename.split('/')[-1].split('_')[0][-2:]
            try:
                if part[-1]=='0':
                    data['band'].append('N/A')
                elif part[-1]=='1':
                    data['band'].append('IN')
                else:
                    data['band'].append('OUT')
            except:
                data['band'].append('N/A')
            
            #Next we find the grating and the wavelength    
            try:
                gstr,wstr = hdr['note'].split(',')
                data['grating'].append(gstr.split('=')[1].strip())
            except:
                data['grating'].append('N/A')
            try:
                gstr,wstr = hdr['note'].split(',')
                data['wavelength'].append(float(wstr.split('=')[1].strip()))
            except:
                data['wavelength'].append(np.nan)
                
        elif proc_num==4:
            data['temp'].append(float(hdr['note'].split('=')[1].strip()))
        elif proc_num==5: 
            pass
        elif proc_num==6: 
            data['target'].append(hdr['note'].split('=')[1].strip())
        elif proc_num==7: 
            data['target'].append(hdr['note'].split('=')[1].strip())
        elif proc_num==8:
            try:
                data['position'].append(literal_eval(hdr['note'].split('=')[1].strip()))
            except: 
                data['position'].append(hdr['note'].split('=')[1].strip())
        elif proc_num==9: 
            data['target'].append(hdr['note'].split('=')[1].strip())

    #Want to turn the lists into array to be used for finding indices
    for key in data.keys(): data[key]=np.asarray(data[key])
    
    #If average frames are also required
    if avg_data:
        reduce_data(data,scale_avg,load_data)
        
    return data
    
def parse_fm(direc,prefix='*',parts=None,inds=None,load_data=True,debayer=False,
                avg_data=False,scale_avg=False,correct_flat=False):    
    '''
    Script to load the requested data from the provided directory.  As we expect
    all the data to be stored in the /incoming directory, no subdirectories are
    searched, though this could be easily included. Standard keys are returned 
    for all inputs, non standard keys depend on the provided prefix.
    
    N.B. This function ONLY works on the data named with the ############
    calibration prefix format.  For a blind search a prefix='*' will return all
    data in the directory, without the non-standard keys.  
    
    N.B. We have used the proper keys here in combination with the expected 
    variations from the EQM to the V&V (i.e. storing the companding key differently)
    
    Inputs:
        
        direc - directory where the data is stored
        
        prefix - a character string that each file must begin with
        
        parts - a list of the requested part numbers (must be numbers, not strings)
        
        inds - a list of the requested indices for each part number.  Must have
        the same length as parts, and parts must be passed to allow for inds. A
        '*' string can be used to return all indices.  A list of order pairs 
        (start and end index) may also be passed for non-continuous selections.
        
        load_data - flag of whether or not to load data into dictionary
        
        debayer - key to also store a debayered copy of the image
        
        avg_data - flag whether to average identical frames of the data
        
        scale_avg - flag to scale the identical frames to a constant value before
        averaging.  See reduce_data function above.

    Outputs:
        data: Dictionary containing the \image data.
            Standard keys include:
                fname: [1 x n] array of file names 
                prefix: [1 x n] array of prefix strings
                part: [1 x n] array of part numbers 
                ind: [1 x n] array of index numbers 
                image: [n x l x s] array of image data (l = number lines, s = number samples)
                camera: [1 x n] array of camera identifier ('E','R','L')
                hdr: [1 x n] array of header information for each file
                exposure: [1 x n] array of commanded exposure times
                filter: [1 x n] array of filter numbers 
                zoom: [1 x n] array of zoom positions in motor counts
                focus: [1 x n] array of focus positions in motor counts
                autofocus: [1 x n] array of autofocus strings; =='0' if not auto, ~='0' if auto
                autoexposure: [1 x n] array of autoexposure strings; =='0' if not auto, ~='0' if auto
                companding: [1 x n] array of companding values; 255==uncompanded, values in range [0,32]
                window: [1 x n] boolean array - 0 if window off, 1 if window on
                sx: [1 x n] array of subframe offset x positions
                sy: [1 x n] array of subframe offset y positions                
                
            Nonstandard keys include:
                flux: [1 x n] array of integrating sphere flux values
                wavelength: [1 xn] array of monochromator wavelengths
                target: [1 x n] array of target descriptions
                position: [1 x n] array of either fiber location or (el,az) tuples
                grating: [1 x n] array of the grating position
                temp:[1 x n] array of the grating position
                band:[1 x n] boolean array - 0 if out of band, 1 if in band                
            
            Reduced keys include:
                reduced: key to include the additional reduced directory
                reduced['avg']: the averaged data
                reduced['std']: the standard deviation of the frames
                reduced['files']: the file names that go into the average
    
    '''
    
    #Check if prrovided directory exists
    if not os.path.isdir(direc):
        print('Directory does not exist.')
        return
    
    #Initiate the standard data dictionary
    data = {}
    data['exposure'] = []
    data['fname'] = []
    data['part'] = []
    data['ind'] = []
    data['filter'] = []
    data['camera'] = []
    data['hdr'] = []
    data['zoom'] = []
    data['focus'] = []
    data['prefix'] = []
    data['sx'] = []
    data['sy'] = []
    data['autoexposure'] = []
    data['autofocus'] = []
    data['companding'] = []
    data['window'] = []
    
    if load_data: data['image'] = []
    if debayer: data['rgb'] = []
    if correct_flat: data['image_corr'] = []
    
    
    #Initiliaze the non-standard keys - each test has a unique key type
    #Procedure number comes from the prefix provided
    proc_num = 0 if prefix=='*' else int(prefix[1])
    if proc_num==1: data['flux'] = []
    elif proc_num==2: data['flux'] = []
    elif proc_num==3: data['grating'],data['wavelength'],data['band'] = [],[],[]
    elif proc_num==4: data['temp'] = []
    elif proc_num==5: pass #Test 451/452 have been removed
    elif proc_num==6: data['target'],data['note'] = [],[]
    elif proc_num==7: data['target'],data['note'] = [],[]
    elif proc_num==8: data['position'] = []
    elif proc_num==9: data['target'] = []
    
    
    #First we will find the filenames based off the provided inputs
    #If no specifics provided - load all files
    if (parts==None)&(inds==None):
        filenames = glob.glob(os.path.join(direc,prefix+'*.png'))
        #Remove all 00 part numbers - they are test images
        bad_ind = []
        [bad_ind.append(i) for i,f in enumerate(filenames) if '00_' in f]
        filenames = np.delete(filenames,bad_ind)
    #If indices provided without part numbers
    elif (parts==None)&(inds!=None):
        print('Part # must be given to provide specific indices')
        return
    #If part numbers provided without indices
    elif (parts!=None)&(inds==None):
        filenames = []
        for part in parts:
            frmt = prefix+'%02i_*.png'%part
            filenames.extend(glob.glob(os.path.join(direc,frmt)))
    #If specific part numbers and indices provided
    elif (parts!=None)&(inds!=None):
        filenames = []
        if len(parts)!=len(inds):
            print('Indices must be provided for each part #.')
            return
        else:
            for part,ind in zip(parts,inds):
                if ind is '*':
                    frmt = prefix+'%02i_*.png'%part
                    filenames.extend(glob.glob(os.path.join(direc,frmt)))
                else:
                    frmt = prefix+'%02i_%04i.png'
                    #First test if ordered pairs were provided
                    try:
                        for (start,end) in ind:
                            for i in range(start,end):
                                f = os.path.join(direc,frmt%(part,i))
                                if os.path.isfile(f):
                                    filenames.append(f)
                    #Otherwise only singular indices have been provides
                    except:
                        for i in ind:
                            f = os.path.join(direc,frmt%(part,i))
                            if os.path.isfile(f):
                                filenames.append(f)
        

    #Now loop through each file and load the corresponding data and parse the file name
    for filename in sorted(filenames):
        
        #If we're on a windows machine fix the \\
        filename = filename.replace('\\','/')
        
        #Load the associated hdr file
        hdr = Image.open(filename).info        
        
        #Next we can go through header information for the necessary data
        #First the filename, prefix, part #, index, and header
        data['fname'].append(filename)
        
        try:
            data['prefix'].append(filename.split('/')[-1].split('_')[0][:-2])
            data['part'].append(int(filename.split('/')[-1].split('_')[0][-2:]))
            data['ind'].append(int(filename.split('/')[-1].split('_')[1][:-4]))
        except:
            data['prefix'].append('N/A')
            data['part'].append('N/A')
            data['ind'].append('N/A')
            
        data['hdr'].append(hdr)
        
        
        #Next the camera (this can be updated later if there is a unique
        #identifier in the header
        data['camera'].append(filename.split('/')[-1][7])
        
        #Next the filter
        data['filter'].append(float(hdr['filter']))

        #Next the integration time (in units of ms)
        data['exposure'].append(float(hdr['exposure']))
        
        #Next the zoom
        data['zoom'].append(float(hdr['mech[2]']))
        
        #Next the focus
        data['focus'].append(float(hdr['focus']))
        
        #Next the offsets
        data['sx'].append(int(hdr['sx']))
        data['sy'].append(int(hdr['sy']))
        
        #Next the auto exposure
        data['autoexposure'].append(hdr['autoexposure'])
        
        #Next the auto focus
        data['autofocus'].append(hdr['autofocus'])
        
        #Next the companding value
        data['companding'].append(int(hdr['compression[1]']))
        
        #Next the window
        if 'TAMB' not in prefix:
            data['window'].append(1) #Temperature tests will always have a window
        else:
            if 'WINDOW' in hdr['note']: #Window is included in the note for ambient
                data['window'].append(1)
            else:
                data['window'].append(0)
        
        #Finally, load the data
        #We decompand immediately
        if load_data:
            #Full resolution
            if int(hdr['compression[1]'])==255:
                data['image'].append(np.flipud(np.fliplr(np.asarray(Image.open(filename)))))
            #If companded, attempt decompanding
            else:
                uncompanded_data = np.asarray(Image.open(filename))
                data['image'].append(np.flipud(np.fliplr(companding(uncompanded_data,int(hdr['compression[1]']),
                                                                    dcoffset=float(hdr['dcoffset'])))))            
        
        #Store the debayered image
        if debayer:
            imageRaw = cv2.imread(filename, cv2.IMREAD_GRAYSCALE | cv2.IMREAD_ANYDEPTH)
            rgb = cv2.cvtColor(imageRaw, cv2.COLOR_BAYER_BG2RGB)
            data['rgb'].append(np.flipud(np.fliplr(rgb)))
                
        if correct_flat:
            try:
                flat = np.loadtxt(os.path.join(datapath,'flats/'+data['camera'][-1]+'%i_%i.csv'%(data['filter'][-1],data['zoom'][-1])),delimiter=',')
                data['image_corr'].append(data['image'][-1]/flat)
            except:
                print('Flat not found')
            
            
        #Now the non-standard keys:
        if proc_num==0: pass
        if proc_num==1: 
            try:
                data['flux'].append(float(hdr['note'].split('=')[1].strip()))
            except:
                data['flux'].append(np.nan)
        elif proc_num==2: 
            try:
                data['flux'].append(float(hdr['note'].split('=')[1].strip()))
            except:
                data['flux'].append(np.nan)
        elif proc_num==3:
            
            #First we find if we are in band or out of band
            part = filename.split('/')[-1].split('_')[0][-2:]
            try:
                if part[-1]=='0':
                    data['band'].append('N/A')
                elif part[-1]=='1':
                    data['band'].append('IN')
                else:
                    data['band'].append('OUT')
            except:
                data['band'].append('N/A')
            
            #Next we find the grating and the wavelength    
            try:
                gstr,wstr = hdr['note'].split(',')
                data['grating'].append(gstr.split('=')[1].strip())
            except:
                data['grating'].append('N/A')
            try:
                gstr,wstr = hdr['note'].split(',')
                data['wavelength'].append(float(wstr.split('=')[1].strip()))
            except:
                data['wavelength'].append(np.nan)
                
        elif proc_num==4:
            data['temp'].append(float(hdr['note'].split('=')[1].strip()))
        
        elif proc_num==5: 
            pass
        
        elif proc_num==6: 
            
            #If JR target, only a TARGET keyword 'TARGET=JR_DOT'
            if len(hdr['note'].split('='))==2:    
                data['target'].append(hdr['note'].split('=')[1].strip())
                data['note'].append('N/A')
                
            #Else a JPL target, with metrology ID 'TARGET=X,METROLOGY=ID#'
            #Or JR target in reverse, 'TARGET=JR_DOT,REVERSE=1'
            else:
                data['target'].append(hdr['note'].split('=')[1].split('=')[0].strip())
                data['note'].append(hdr['note'].split('=')[1].strip())
                
        elif proc_num==7: 
            data['target'].append(hdr['note'].split('=')[1].split('=')[0].strip())
            data['note'].append(hdr['note'].split('=')[1].strip())
       
        elif proc_num==8:
            pass
            #try:
                #data['position'].append(literal_eval(hdr['note'].split('=')[1].strip()))
            #except: 
                #data['position'].append(int(hdr['note'].split('=')[1].strip()))
        
        elif proc_num==9: 
            data['target'].append(hdr['note'].split('=')[1].strip())

    #Want to turn the lists into array to be used for finding indices
    for key in data.keys(): data[key]=np.asarray(data[key])
    
    #If average frames are also required
    if avg_data:
        reduce_data(data,scale_avg,load_data)
        
    return data
    
def parse_msss(direc,wildcard,parts=None,inds=None,load_data=True,
                avg_data=False,scale_avg=False):    
    '''
    Script to load the requested data from the provided directory.  As we expect
    all the data to be stored in the /incoming directory, no subdirectories are
    searched, though this could be easily included. Standard keys are returned 
    for all inputs, non standard keys depend on the provided prefix.
    
    N.B. This function ONLY works on the data named with the ############
    calibration prefix format.  For a blind search a prefix='*' will return all
    data in the directory, without the non-standard keys.
    
    
    Inputs:
        
        direc - directory where the data is stored
        
        wildcard - a substring that each file must contain. Replaces prefix
                    Options are: ['*','abs','lin','ptc','dist','dot','focal','stray']
        
        parts - a list of the requested part letters (must be strings)
        
        inds - a list of the requested indices for each part number.  Must have
        the same length as parts, and parts must be passed to allow for inds. A
        '*' string can be used to return all indices.  A list of order pairs 
        (start and end index) may also be passed for non-continuous selections.
        
        load_data - flag of whether or not to load data into dictionary
        
        avg_data - flag whether to average identical frames of the data
        
        scale_avg - flag to scale the identical frames to a constant value before
        averaging.  See reduce_data function above.

    Outputs:
        data: Dictionary containing the \image data.
            Standard keys include:
                fname: [1 x n] array of file names 
                wildcard: [1 x n] array of wildcard
                part: [1 x n] array of part numbers 
                ind: [1 x n] array of index numbers 
                debayered: [1 x n] boolean array of if the image has been debayered
                image: [n x l x s] array of image data (l = number lines, s = number samples)
                camera: [1 x n] array of camera identifier ('E','R','L')
                hdr: [1 x n] array of header information for each file
                exposure: [1 x n] array of commanded exposure times
                filter: [1 x n] array of filter numbers 
                zoom: [1 x n] array of zoom positions in motor counts
                focus: [1 x n] array of focus positions in motor counts
                autofocus: [1 x n] array of autofocus strings; =='0' if not auto, ~='0' if auto
                autoexposure: [1 x n] array of autoexposure strings; =='0' if not auto, ~='0' if auto
                companding: [1 x n] array of companding values; 255==uncompanded, values in range [0,32]
                window: [1 x n] boolean array - 0 if window off, 1 if window on
                sx: [1 x n] array of subframe offset x positions
                sy: [1 x n] array of subframe offset y positions                
                
            Nonstandard keys include:
                flux: [1 x n] array of integrating sphere flux values
                position: [1 x n] array of target distance in meters
                note: [1 x n] array of raw note string in header  
                ND: [1 x n] array of ND filter values          
            
            Reduced keys include:
                reduced: key to include the additional reduced directory
                reduced['avg']: the averaged data
                reduced['std']: the standard deviation of the frames
                reduced['files']: the file names that go into the average
    
    '''
    
    #Check if prrovided directory exists
    if not os.path.isdir(direc):
        print('Directory does not exist.')
        return
    
    #Initiate the standard data dictionary
    data = {}
    data['exposure'] = []
    data['fname'] = []
    data['wildcard'] = []
    data['part'] = []
    data['ind'] = []
    data['filter'] = []
    data['camera'] = []
    data['hdr'] = []
    data['zoom'] = []
    data['focus'] = []
    data['sx'] = []
    data['sy'] = []
    data['autoexposure'] = []
    data['autofocus'] = []
    data['companding'] = []
    data['debayered'] = []
    
    if load_data:
        data['image'] = []
    
    
    #Initiliaze the non-standard keys
    #Order matter here for the subset strings - i.e. 'hot' is subset of 'hotmech'
    #Since we just loop through wildcards later, having substrings at the end
    #is necessary to get the right test type.
    wildcards = ['*','abs','dist','dot','focal','lin','ptc','stray',
                 'colddark','coldark','coldmech','coldstart','final','hottocold',
                 'hotmech','hotstart','hot','overnight','rampcold','tvpre',
                 'm20','m30','m30','m40','m55','p40','p60','pumpdownb','pumpdown',
                 'rampfocusb','rampfocus','ramp','targetsetup','setup']
    if wildcard not in wildcards:
        print('Please provide a valid wildcard')
        return
        
    if wildcard=='*': data['note'] = []
    elif wildcard=='abs': data['flux'] = []
    elif wildcard=='dist': data['position'] = []
    elif wildcard=='dot': data['position'] = []
    elif wildcard=='focal': data['position'] = []
    elif wildcard=='lin': data['flux'] = []
    elif wildcard=='ptc': data['flux'],data['ND'] = [],[]
    elif wildcard=='stray': data['note'] = []
    else: data['note'] = []

    
    #First we will find the filenames based off the provided inputs
    #If no specifics provided - load all files
    if (parts==None)&(inds==None):
        filenames = glob.glob(os.path.join(direc,'*'+wildcard+'*.png'))
    #If indices provided without part numbers
    elif (parts==None)&(inds!=None):
        print('Part # must be given to provide specific indices')
        return
    #If part numbers provided without indices
    elif (parts!=None)&(inds==None):
        filenames = []
        for part in parts:
            frmt = '*'+wildcard+part+'*.png'
            filenames.extend(glob.glob(os.path.join(direc,frmt)))
    #If specific part numbers and indices provided
    elif (parts!=None)&(inds!=None):
        filenames = []
        if len(parts)!=len(inds):
            print('Indices must be provided for each part #.')
            return
        else:
            for part,ind in zip(parts,inds):
                if ind is '*':
                    frmt = '*'+wildcard+part+'*.png'
                    filenames.extend(glob.glob(os.path.join(direc,frmt)))
                else:
                    frmt = '*'+wildcard+part+'%03i'+'*.png'
                    #First test if ordered pairs were provided
                    try:
                        for (start,end) in ind:
                            for i in range(start,end):
                                f = glob.glob(os.path.join(direc,frmt%i))[0]
                                filenames.append(f)
                    #Otherwise only singular indices have been provided
                    except:
                        for i in ind:
                            f = glob.glob(os.path.join(direc,frmt%i))[0]
                            if os.path.isfile(f):
                                filenames.append(f)        

    #Now loop through each file and load the corresponding data and parse the file name
    for filename in sorted(filenames):
        #If we're on a windows machine fix the \\
        filename = filename.replace('\\','/')
        
        #We search for the wildcard here, rather than loop through wildcards above
        for w in wildcards:
            if w in filename:
                data['wildcard'].append(w)
                break #We break to catch the ID
                
        #Next the part - it always come immediately after the wildcard
        #There are a few peculiar wildcards for part index
        #Again order matters - pumpdown needs to come after pumpdownb
        
        wind = filename.find(w) #wildcard index
        part_ind = wind+len(w) #part index
        if 'final' in filename:
            data['part'].append('N/A')
        elif 'pre' in filename:
            data['part'].append('N/A')
        elif 'pumpdownb' in filename:
            data['part'].append('b')
        elif 'pumpdown' in filename:
            data['part'].append('N/A')
        elif 'rampfocusb' in filename:
            data['part'].append('b')
        elif 'rampfocus' in filename:
            data['part'].append('N/A')
        elif 'targetsetup' in filename:
            data['part'].append('N/A')
        elif 'ax' in filename:
            data['part'].append('ax')
        else:
            data['part'].append(filename[part_ind])
        
        #Next the ind - most are ints, some data have been debayered and have 
        #an extra 'i' after the index.  We account for this and record if debayered.
        if 'i.png' in filename:
            data['debayered'].append(1)
            data['ind'].append(int(filename[part_ind+1:-5]))
        else:
            data['debayered'].append(0)
            #'pre' and 'final' wildcards do not have associatd part data
            #and a few files are listed as parts 'ax' for the 'm20' TVAC data
            if 'final' in filename:
                data['ind'].append(int(filename[part_ind:-4]))
            elif 'pre' in filename:
                data['ind'].append(int(filename[part_ind:-4]))
            elif 'pumpdownb' in filename:
                data['ind'].append(int(filename[part_ind:-4]))
            elif 'pumpdown' in filename:
                data['ind'].append(int(filename[part_ind:-4]))
            elif 'rampfocusb' in filename:
                data['ind'].append(int(filename[part_ind:-4]))
            elif 'rampfocus' in filename:
                data['ind'].append(int(filename[part_ind:-4]))
            elif 'targetsetup' in filename:
                data['ind'].append(int(filename[part_ind:-4]))
            elif 'ax' in filename:
                data['ind'].append(int(filename[part_ind+2:-4]))
            else:
                data['ind'].append(int(filename[part_ind+1:-4]))
        
        
        #Load the associated hdr file
        hdr = Image.open(filename).info        
        
        #Next we can go through header information for the necessary data
        #First the filename, prefix, part #, index, and header
        data['fname'].append(filename)
        data['hdr'].append(hdr)        
        
        #Next the camera (this can be updated later if there is a unique
        #identifier in the filename
        if int(filename[wind-1])==1:
            data['camera'].append('R') 
        else: 
            data['camera'].append('L')
        
        #Next the filter
        data['filter'].append(float(hdr['filter']))

        #Next the integration time (in units of ms)
        data['exposure'].append(float(hdr['exposure']))
        
        #Next the zoom
        data['zoom'].append(float(hdr['mech[2]']))
        
        #Next the focus
        data['focus'].append(float(hdr['mech[0]']))
        
        #Next the offsets - these are merged in the sx key
        data['sx'].append(int(hdr['sx'].split()[0]))
        data['sy'].append(int(hdr['sx'].split()[2]))
        
        #Next the auto exposure
        data['autoexposure'].append(hdr['autoexposure'])
        
        #Next the auto focus
        data['autofocus'].append(hdr['autofocus'])
        
        #Next the companding value
        data['companding'].append(int(hdr['compression[0,1]'].split()[1]))
        
        
        #Finally, load the data
        #We decompand immediately
        if load_data:
            #Full resolution
            if int(hdr['compression[0,1]'].split()[1])==255:
                data['image'].append(np.asarray(Image.open(filename)))
            #If companded, attempt decompanding
            else:
                uncompanded_data = np.asarray(Image.open(filename))
                data['image'].append(companding(uncompanded_data,int(hdr['compression[0,1]'].split()[1]),
                                                dcoffset=float(hdr['dcoffset'])))
            
        #Now the non-standard keys. There's a lot of catches with the MSSS
        #data as the notes are not regularly formatted.  Any additional formats
        #will need additional logics added to catch all exceptions.
        
        if wildcard=='*': 
            #Not all files have notes 
            try:
                data['note'].append(hdr['note'])
            except:
                data['note'].append('N/A')            
        
        elif wildcard=='abs':
            try:
                note = hdr['note']
                floats = [float(t) for t in note.split() 
                            if t.lstrip('+-').replace('.', '', 1).isdigit()]
                #If more than one number, then a rerun frame, still take the first
                if len(floats)>1:
                    data['flux'].append(floats[0])
                #If one number found, then flux frame
                if len(floats)==1: 
                    data['flux'].append(floats[0])
                #If no numbers found, dark frame
                else:
                    data['flux'].append(0)
            except:
                data['flux'].append(np.nan)
                
        elif wildcard=='lin':
            try:
                note = hdr['note']
                floats = [float(t) for t in note.split() 
                            if t.lstrip('+-').replace('.', '', 1).isdigit()]
                #If one number found, then flux frame
                if len(floats)==1: 
                    data['flux'].append(floats[0])
                #If no numbers found, dark frame
                else:
                    data['flux'].append(0)
            except:
                data['flux'].append(np.nan)
        
        elif wildcard=='ptc':
            try:
                note = hdr['note']
                floats = [float(t) for t in note.split() 
                            if t.lstrip('+-').replace('.', '', 1).isdigit()]
                #If two numbers found, flux frame with ND filter
                #First is flux, second is ND filter
                if len(floats)==2: 
                    data['flux'].append(floats[0])
                    data['ND'].append(floats[1])
                #If one number found, then no ND filter
                elif len(floats)==1: 
                    data['flux'].append(floats[0])
                    data['ND'].append(100)
                #If no numbers found, dark frame
                else:
                    data['flux'].append(0)
                    data['ND'].append(0)
            except:
                data['flux'].append(np.nan) 
                data['ND'].append(np.nan)
        
        elif wildcard=='dist':
            try:
                note = hdr['note']
                floats = [float(t) for t in note.split() 
                            if t.lstrip('+-').replace('.', '', 1).isdigit()]
                #Distance found
                if len(floats)==1: 
                    data['position'].append(floats[0])
                #If no numbers found, bad frame
                else:
                    data['position'].append(np.nan)
            except:
                data['position'].append(np.nan)
        
        #Dot frames are the weirdest one.  Most have find-able distances, however
        #a couple used ~2.5m or 5ish as distances, which makes finding the numbers
        #harder.  If no numbers are found, those are searched for and if they are
        #not found, then assume distance was not recorded       
        elif wildcard=='dot':
            try:
                note = hdr['note']
                floats = [float(t) for t in note.split() 
                            if t.lstrip('+-').replace('.', '', 1).isdigit()]
                #Distance found
                if len(floats)==1: 
                    data['position'].append(floats[0])
                #If no numbers found, check if contains ~2.5m or 5ish meters
                else:
                    if '~2.5m' in note:
                        data['position'].append(2.5)
                    elif '5ish' in note:
                        data['position'].append(5.0)
                    else:
                        data['position'].append(np.nan)
            except:
                data['position'].append(np.nan)
        
        elif wildcard=='focal':
            try:
                note = hdr['note']
                floats = [float(t) for t in note.split() 
                            if t.lstrip('+-').replace('.', '', 1).isdigit()]
                #Distance found
                if len(floats)==1: 
                    data['position'].append(floats[0])
                #If no numbers found, bad frame
                else:
                    data['position'].append(np.nan)
            except:
                data['position'].append(np.nan) 
                
                
        elif wildcard=='stray': data['note'].append(hdr['note'])
        
        else:
            #Not all files have notes 
            try:
                data['note'].append(hdr['note'])
            except:
                data['note'].append('N/A')
            
    #Want to turn the lists into array to be used for finding indices
    for key in data.keys(): data[key]=np.asarray(data[key])
    
    #Finally update the flux key to the actual values based off the amps
    if 'flux' in data.keys():
        data['flux'][np.where(data['flux']==6)] = 3.8
        data['flux'][np.where(data['flux']==7)] = 6.5
        data['flux'][np.where(data['flux']==7)] = 10.5
    
    #If average frames are also required
    if avg_data:
        reduce_data(data,scale_avg,load_data)
        
    return data
    
def check_saturation_subframe(data,size='full',sat_cut=1250,perc_cut=0):
    
    if len(data['image'])==0:
        print('No subframe images.')
        return
    
    #Find RGB pixels
    r_img,g_img,b_img = create_pixel_maps('BGGR') 
    
    #Setup a boolean array, selecting region of provided size
    if size=='full':
        central = np.ones(np.size(data['image'][0]))
    else:
        central = np.zeros(np.size(data['image'][0]))
        central[600-size:600+size,824-size:824+size] = 1
        
    slit = np.zeros(np.shape(data['image'][0]))
    sx = data['sx'][0]
    sy = data['sy'][0]
    r_subimg = r_img[sx:sx+slit.shape[0],sy:sy+slit.shape[1]]
    r_ind = np.where((r_subimg==1)&(slit==1))   
    g_subimg = g_img[sx:sx+slit.shape[0],sy:sy+slit.shape[1]]
    g_ind = np.where((g_subimg==1)&(slit==1)) 
    b_subimg = b_img[sx:sx+slit.shape[0],sy:sy+slit.shape[1]]
    b_ind = np.where((b_subimg==1)&(slit==1))  

    #Find the specific indices of each color in the region of interest    
    r_ind = np.where((r_subimg==1))
    r_avg_ind = np.where((r_subimg==1)&(central.reshape(np.shape(data['image'][0]))==1))
    g_ind = np.where((g_subimg.reshape(np.shape(data['image'][0]))==1))
    g_avg_ind = np.where((g_subimg==1)&(central.reshape(np.shape(data['image'][0]))==1))
    b_ind = np.where((b_subimg.reshape(np.shape(data['image'][0]))==1))
    b_avg_ind = np.where((b_subimg==1)&(central.reshape(np.shape(data['image'][0]))==1))
    
    counter=0
    #Calculate saturation statistics
    for i,image in enumerate(data['image']):
        
        num_r_fl = len(np.where(image[r_avg_ind]>sat_cut)[0])
        num_g_fl = len(np.where(image[g_avg_ind]>sat_cut)[0])
        num_b_fl = len(np.where(image[b_avg_ind]>sat_cut)[0])

        perc_r_fl = num_r_fl/len(r_ind[0])*100
        perc_g_fl = num_g_fl/len(g_ind[0])*100
        perc_b_fl = num_b_fl/len(b_ind[0])*100
        
        if ((perc_r_fl<=perc_cut)&(perc_g_fl<=perc_cut)&(perc_b_fl<=perc_cut)):
            pass
            #print(data['fname'][i].split('/')[-1]+' all clear.')
            #print('Filter:%i , Zoom:%i , Focus:%i , AutoFocus: '%(data['filter'][i],data['zoom'][i],data['focus'][i])+
            #          data['autofocus'][i]+' AutoExposure: '+data['autoexposure'][i])
        else:
            counter+=1
            print(data['fname'][i].split('/')[-1]+':')
            print('Filter:%i , Zoom:%i , Focus:%i , AutoFocus: '%(data['filter'][i],data['zoom'][i],data['focus'][i])+
                      data['autofocus'][i]+' AutoExposure: '+data['autoexposure'][i])
            
        if perc_r_fl>perc_cut:
            print('Flagged R Pixels: %i/%i = %f%%'%(num_r_fl,len(r_ind[0]),perc_r_fl))
            print('\n')
        if perc_g_fl>perc_cut:
            print('Flagged G Pixels: %i/%i = %f%%'%(num_g_fl,len(g_ind[0]),perc_g_fl))
            print('\n')
        if perc_b_fl>perc_cut:
            print('Flagged B Pixels: %i/%i = %f%%'%(num_b_fl,len(b_ind[0]),perc_b_fl))
            print('\n')
        
    if counter==0:
        print('All subframes clear!')
        
def check_saturation(data,size='full',sat_cut=1250,perc_cut=0):
    
    if len(data['image'])==0:
        print('No full frame images.')
        return
    
    #Find RGB pixels
    r_img,g_img,b_img = create_pixel_maps('BGGR') 
    
    #Setup a boolean array, selecting region of provided size
    if size=='full':
        central = np.ones((1200,1648))
    else:
        central = np.zeros((1200,1648))
        central[600-size:600+size,824-size:824+size] = 1

    #Find the specific indices of each color in the region of interest    
    r_ind = np.where((r_img==1))
    r_avg_ind = np.where((r_img==1)&(central==1))
    g_ind = np.where((g_img==1))
    g_avg_ind = np.where((g_img==1)&(central==1))
    b_ind = np.where((b_img==1))
    b_avg_ind = np.where((b_img==1)&(central==1))

    counter = 0
    #Calculate saturation statistics
    for i,image in enumerate(data['image']):
        
        num_r_fl = len(np.where(image[r_avg_ind]>sat_cut)[0])
        num_g_fl = len(np.where(image[g_avg_ind]>sat_cut)[0])
        num_b_fl = len(np.where(image[b_avg_ind]>sat_cut)[0])

        perc_r_fl = num_r_fl/len(r_ind[0])*100
        perc_g_fl = num_g_fl/len(g_ind[0])*100
        perc_b_fl = num_b_fl/len(b_ind[0])*100
        
        if ((perc_r_fl<=perc_cut)&(perc_g_fl<=perc_cut)&(perc_b_fl<=perc_cut)):
            pass
            #print(data['fname'][i].split('/')[-1]+' all clear.')
            #print('Filter:%i , Zoom:%i , Focus:%i , Exposure:%f , AutoFocus: '%(data['filter'][i],data['zoom'][i],data['focus'][i],data['exposure'][i])+
            #          data['autofocus'][i]+' AutoExposure: '+data['autoexposure'][i])
        else:
            counter+=1
            print(data['fname'][i].split('/')[-1]+':')
            print('Filter:%i , Zoom:%i , Focus:%i , Exposure:%f, AutoFocus: '%(data['filter'][i],data['zoom'][i],data['focus'][i],data['exposure'][i])+
                      data['autofocus'][i]+' AutoExposure: '+data['autoexposure'][i])
            
        if perc_r_fl>perc_cut:
            print('Flagged R Pixels: %i/%i = %f%%'%(num_r_fl,len(r_ind[0]),perc_r_fl))
        if perc_g_fl>perc_cut:
            print('Flagged G Pixels: %i/%i = %f%%'%(num_g_fl,len(g_ind[0]),perc_g_fl))
        if perc_b_fl>perc_cut:
            print('Flagged B Pixels: %i/%i = %f%%'%(num_b_fl,len(b_ind[0]),perc_b_fl))
            
    if counter==0:
        print('All full frames clear!')
            
        print('\n')



def create_pixel_maps(pattern='RGGB',shape=(1200,1648),offset=(0,0)):
    '''
    Function that creates three boolean arrays of a given size that indicate the
    location of the RGB pixels of the bayer pattern. An offset can also be 
    provided, though for Mastcam-Z the offsets must be a full bayer pattern and
    so should never split a 2x2 grid.
    
    N.B. Mastcam-Z has an 'RGGB' pattern - so the default will almost always be used
    
    Inputs:
        
        pattern - string indicating the color pattern from top left to bottom right
        Can be either 'RGGB', 'BGGR', 'GRBG', 'GBRG'. Default is 'RGGB'
        
        shape - the size of the arrays to be returned.  Default is [1200 x 1648]
        
        offset - the offset from the corner of the array to include.  Default is (0,0).
        
    Outputs:
        
        r_img - boolean array of the location of the red pixels
        
        g_img - boolean array of the location of the green pixels
        
        b_img - boolean array of the location of the blue pixels
    '''
    
    #Parse inputs    
    nx,ny = shape
    sx,sy = offset
    
    #First make full sized maps, then return the sub arrays
    if pattern=='RGGB':
        r = np.kron([[1,0]*824,[0,0]*824]*600,np.ones((1,1)))
        g = np.kron([[0,1]*824,[1,0]*824]*600,np.ones((1,1)))
        b = np.kron([[0,0]*824,[0,1]*824]*600,np.ones((1,1)))
        return r[sx:sx+nx,sy:sy+ny],g[sx:sx+nx,sy:sy+ny],b[sx:sx+nx,sy:sy+ny]
    elif pattern=='BGGR':
        r = np.kron([[0,0]*824,[0,1]*824]*600,np.ones((1,1)))
        g = np.kron([[0,1]*824,[1,0]*824]*600,np.ones((1,1)))
        b = np.kron([[1,0]*824,[0,0]*824]*600,np.ones((1,1)))
        return r[sx:sx+nx,sy:sy+ny],g[sx:sx+nx,sy:sy+ny],b[sx:sx+nx,sy:sy+ny]        
    elif pattern=='GRBG':
        r = np.kron([[0,1]*824,[0,0]*824]*600,np.ones((1,1)))
        g = np.kron([[1,0]*824,[0,1]*824]*600,np.ones((1,1)))
        b = np.kron([[0,0]*824,[1,0]*824]*600,np.ones((1,1)))
        return r[sx:sx+nx,sy:sy+ny],g[sx:sx+nx,sy:sy+ny],b[sx:sx+nx,sy:sy+ny]
    elif pattern=='GBRG':
        r = np.kron([[0,0]*824,[0,1]*824]*600,np.ones((1,1)))
        g = np.kron([[1,0]*824,[0,1]*824]*600,np.ones((1,1)))
        b = np.kron([[0,0]*824,[1,0]*824]*600,np.ones((1,1)))  
        return r[sx:sx+nx,sy:sy+ny],g[sx:sx+nx,sy:sy+ny],b[sx:sx+nx,sy:sy+ny]      
    else:
        print('Please enter a valid bayer mask.')
        return  

#Finally we set up some linear fitting routines


#Set up the linear regression model - this we will parallelize
from scipy.odr import Model,Data,ODR
linear = Model(lambda B,x: B[0]*x+B[1]) 

def linear_ols_fit(x,y,linearity_cut=np.inf,cut_x=False): 
    '''
    Ordinary least squares linear fitting routine.  Typically used for fitting
    the Signal vs Variance plot for the Photon Transfer.
    
    N.B. The linearity cut is defaulted to the x variable, as this is the
    funtion used for the Signal vs Variance.
    
    Inputs:
        
        x - independent variable to fit
        
        y - dependent variable 
        
        linearity_cut - value at which to cut the linear fit. Default True.
        
        cut_x - apply the linearity cut to the independent variable.  If False,
        the cut is applied to the dependent variable.
        
    Outputs:
        
        m - slope of the best fit line
        
        m_err - error on the best fit slope
        
        b - offset of the best fit line
        
        b_err - error on the best fit offset
    '''   
    
    #First determine which indices meets the linearity cut
    if cut_x:
        linear_ind = np.where(x<linearity_cut)[0]
    else:
        linear_ind = np.where(y<linearity_cut)[0]
    
    #Provide the data to the scipy.odr solver    
    data = Data(x[linear_ind],y[linear_ind])
    #Set up the ODR.  Intial guesses are provided from the first two entried
    #of the supplied variables.  The fit is not very sensitive to initial guess.
    odr = ODR(data,linear,beta0 = [(y[1]-y[0])/(x[1]-x[0]),y[0]])
    #Run the solver
    result = odr.run()
    #Grab the result
    m,b = result.beta
    #Grab the errors in the parameters
    m_err,b_err = result.sd_beta
    return(m,m_err,b,b_err)     

def linear_wls_fit(x,y,w,linearity_cut=np.inf,cut_x=False):
    '''
    Weighted least squares linear fitting routine.  Typically used for fitting
    the linearity plot for the Photon Transfer.
    
    N.B. The linearity cut is defaulted to the y variable
    
    Inputs:
        
        x - independent variable to fit
        
        y - dependent variable 
        
        w - error in the dependent variable
        
        linearity_cut - value at which to cut the linear fit. Default False.
        
        cut_x - apply the linearity cut to the independent variable.  If False,
        the cut is applied to the dependent variable.
        
    Outputs:
        
        m - slope of the best fit line
        
        m_err - error on the best fit slope
        
        b - offset of the best fit line
        
        b_err - error on the best fit offset
    '''  
    
    #Methodology matches that of the ordinary least squares function    
    if cut_x:
        linear_ind = np.where(x<linearity_cut)[0]
    else:
        linear_ind = np.where(y<linearity_cut)[0]
    
    #Pass error in the dependent variable as well
    data = Data(x[linear_ind],y[linear_ind],1/w[linear_ind]**2)
    odr = ODR(data,linear,beta0 = [(y[1]-y[0])/(x[1]-x[0]),y[0]])
    result = odr.run()
    m,b = result.beta
    m_err,b_err = result.sd_beta
    return (m,m_err,b,b_err)
    
def linear_gls_fit(x,y,wd,we,linearity_cut=np.inf,cut_x=False):
    '''
    Weighted least squares linear fitting routine.  Typically used for fitting
    the linearity plot for the Photon Transfer.
    
    N.B. The linearity cut is defaulted to the y variable
    
    Inputs:
        
        x - independent variable to fit
        
        y - dependent variable 
        
        wd - error in the independent variable
        
        we - error in the dependent variable
        
        linearity_cut - value at which to cut the linear fit. Default False.
        
        cut_x - apply the linearity cut to the independent variable.  If False,
        the cut is applied to the dependent variable.
        
    Outputs:
        
        m - slope of the best fit line
        
        m_err - error on the best fit slope
        
        b - offset of the best fit line
        
        b_err - error on the best fit offset
    '''  
    
    #Methodology matches that of the ordinary least squares function       
    if cut_x:
        linear_ind = np.where(x<linearity_cut)[0]
    else:
        linear_ind = np.where(y<linearity_cut)[0]
    
    #Pass error in both independent and dependent variables as well    
    data = Data(x[linear_ind],y[linear_ind],1/wd[linear_ind]**2,1/we[linear_ind]**2)
    odr = ODR(data,linear,beta0 = [(y[1]-y[0])/(x[1]-x[0]),0])
    result = odr.run()
    m,b = result.beta
    m_err,b_err = result.sd_beta
    return (m,m_err,b,b_err)
    
def mergeDicts(dict1,dict2):
    """
    A very simply function to merge two dictionaries, assuming that the arrays of each key are 1D
    and that at most there are two layers to the input dictionaries: keys and subkeys.  The function
    will return a new dictionary that is the element-wise concatenation of the two inputs.
    
    N.B. The stucture of dict 1 and dict2 must match exactly.  It is very specific and is really
    only applicable for use on the spectral_throughput calculations.
    
    Inputs:
        
        dict1 - first dictionary to be merged.  Keys can have at most one subkey.
        
        dict2 - first dictionary to be merged.  Keys can have at most one subkey.
        
    Outputs:
        
        merged - a new dictionary that matches the structure of the inputs dictionaries
        that has concatenated each key of dict1 and dict2 together
    """
    merged = {}
    for key in dict1.keys():
        try:
            merged[key] = {}
            for subkey in dict1[key].keys():
                merged[key][subkey] = np.concatenate((dict1[key][subkey],dict2[key][subkey]))
        except:
            merged[key] = np.concatenate((dict1[key],dict2[key]))
    return merged